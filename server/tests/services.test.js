jest.mock('../middleware/auth', () => ({
  protect: (req, res, next) => {
    const raw = req.headers['x-user'];
    req.user = raw ? JSON.parse(raw) : { _id: 'u1', role: 'stylist', businessId: 'biz-1', branch: 'Main', name: 'Stylist' };
    return next();
  },
  adminOnly: (req, res, next) => next(),
  requireRole: () => (req, res, next) => next(),
}));

jest.mock('../models/BusinessSetting', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/ServiceItem', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndDelete: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/StaffSchedule', () => ({
  find: jest.fn(),
  deleteMany: jest.fn(),
  insertMany: jest.fn(),
}));
jest.mock('../models/Appointment', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../models/User', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../models/Sale', () => ({
  create: jest.fn(),
}));
jest.mock('../models/Payment', () => ({
  create: jest.fn(),
}));
jest.mock('../models/Customer', () => ({
  findOne: jest.fn(),
}));
jest.mock('../models/MpesaCallback', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const request = require('supertest');
const express = require('express');
const mongoose = require('mongoose');
const BusinessSetting = require('../models/BusinessSetting');
const ServiceItem = require('../models/ServiceItem');
const StaffSchedule = require('../models/StaffSchedule');
const Appointment = require('../models/Appointment');
const User = require('../models/User');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const Customer = require('../models/Customer');
const MpesaCallback = require('../models/MpesaCallback');
const servicesRouter = require('../routes/services');

const app = express();
app.use(express.json());
app.use('/api/services', servicesRouter);

const BIZ_ID = '64b64c0f9a4b2c001a7f1111';
const SERVICE_ID_1 = '64b64c0f9a4b2c001a7f2221';
const SERVICE_ID_2 = '64b64c0f9a4b2c001a7f2222';
const STAFF_ID = '64b64c0f9a4b2c001a7f3331';
const OTHER_USER_ID = '64b64c0f9a4b2c001a7f3332';
const APPOINTMENT_ID = '64b64c0f9a4b2c001a7f4441';
const SALE_ID = '64b64c0f9a4b2c001a7f5551';
const CUSTOMER_ID = '64b64c0f9a4b2c001a7f6661';

const admin = { _id: 'u-admin', role: 'admin', businessId: BIZ_ID, branch: 'Main', name: 'Admin' };
const stylist = { _id: STAFF_ID, role: 'stylist', businessId: BIZ_ID, branch: 'Main', name: 'Amina Stylist' };
const cashier = { _id: 'u-cashier', role: 'cashier', businessId: BIZ_ID, branch: 'Main', name: 'Cashier' };
const asUser = (user) => ({ 'x-user': JSON.stringify(user) });

const withSort = (value, sort = jest.fn().mockResolvedValue(value)) => ({ sort });
const userQuery = (doc) => ({
  select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) }),
});

function enableServices(enabled = true, overrides = {}) {
  const settings = {
    ...(enabled
      ? { businessType: 'salon', enabledModules: ['services'] }
      : { businessType: 'general_retail', enabledModules: [] }),
    gatewayCash: true,
    gatewayCard: true,
    gatewayMpesa: true,
    requireCustomerOnSale: false,
    ...overrides,
  };
  BusinessSetting.findOne.mockReturnValue({
    select: jest.fn().mockReturnValue({
      lean: jest.fn().mockResolvedValue(settings),
    }),
  });
}

function makeSession() {
  return {
    startTransaction: jest.fn(),
    commitTransaction: jest.fn().mockResolvedValue(undefined),
    abortTransaction: jest.fn().mockResolvedValue(undefined),
    endSession: jest.fn(),
  };
}

const serviceDoc = (overrides = {}) => ({
  _id: SERVICE_ID_1,
  name: 'Haircut',
  description: 'Classic cut',
  category: 'Hair',
  price: 500,
  durationMinutes: 45,
  available: true,
  save: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

const START_AT = new Date('2026-12-30T07:00:00.000Z');
const START_EAT_DAY = new Date(START_AT.getTime() + 3 * 60 * 60 * 1000).getUTCDay();

const appointmentDoc = (overrides = {}) => ({
  _id: APPOINTMENT_ID,
  appointmentNumber: 'APT-00001',
  customerName: 'Jane Wanjiku',
  customerPhone: '0712345678',
  staff: STAFF_ID,
  staffName: 'Amina Stylist',
  items: [{ service: SERVICE_ID_1, name: 'Haircut', price: 500, durationMinutes: 45, quantity: 1, subtotal: 500 }],
  subtotal: 500,
  total: 500,
  totalDuration: 45,
  startAt: START_AT,
  endAt: new Date(START_AT.getTime() + 45 * 60000),
  notes: '',
  status: 'scheduled',
  paymentStatus: 'unpaid',
  sale: null,
  receiptNumber: '',
  save: jest.fn().mockResolvedValue(undefined),
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  enableServices(true);
});

describe('services module access', () => {
  it('rejects requests when the services module is disabled', async () => {
    enableServices(false);
    const res = await request(app).get('/api/services/catalog').set(asUser(admin));

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/not enabled/i);
  });

  it('rejects users without the services_manage permission', async () => {
    const res = await request(app).get('/api/services/catalog').set(asUser(cashier));

    expect(res.status).toBe(403);
    expect(res.body.message).toMatch(/services_manage/);
  });
});

describe('service catalog', () => {
  it('lists services with filters', async () => {
    ServiceItem.find.mockReturnValue(withSort([serviceDoc()]));

    const res = await request(app)
      .get('/api/services/catalog?category=Hair&search=cut&available=true')
      .set(asUser(stylist));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ services: [expect.objectContaining({ name: 'Haircut' })], total: 1 });
    const filter = ServiceItem.find.mock.calls[0][0];
    expect(filter).toEqual(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      category: 'Hair',
      available: true,
      name: { $regex: 'cut', $options: 'i' },
    }));
  });

  it('creates a catalog service', async () => {
    ServiceItem.findOne.mockResolvedValue(null);
    ServiceItem.create.mockResolvedValue(serviceDoc({ _id: 's-new', name: 'Hair Coloring', price: 1200, durationMinutes: 90 }));

    const res = await request(app)
      .post('/api/services/catalog')
      .set(asUser(admin))
      .send({ name: 'Hair Coloring', category: 'Color', price: 1200, durationMinutes: 90, description: 'Full color' });

    expect(res.status).toBe(201);
    expect(ServiceItem.create).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      name: 'Hair Coloring',
      description: 'Full color',
      category: 'Color',
      price: 1200,
      durationMinutes: 90,
      available: true,
    });
  });

  it('rejects duplicate service names on create', async () => {
    ServiceItem.findOne.mockResolvedValue(serviceDoc());

    const res = await request(app)
      .post('/api/services/catalog')
      .set(asUser(admin))
      .send({ name: 'haircut', price: 500, durationMinutes: 45 });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already exists/i);
    expect(ServiceItem.create).not.toHaveBeenCalled();
  });

  it('validates service duration and price', async () => {
    const res = await request(app)
      .post('/api/services/catalog')
      .set(asUser(admin))
      .send({ name: 'Quick trim', price: 200, durationMinutes: 2 });

    expect(res.status).toBe(422);
    expect(ServiceItem.create).not.toHaveBeenCalled();
  });

  it('updates a catalog service and blocks duplicate renames', async () => {
    const service = serviceDoc();
    ServiceItem.findOne.mockResolvedValueOnce(service);

    const updated = await request(app)
      .put(`/api/services/catalog/${SERVICE_ID_1}`)
      .set(asUser(admin))
      .send({ price: 650, durationMinutes: 60, available: false });

    expect(updated.status).toBe(200);
    expect(service.price).toBe(650);
    expect(service.durationMinutes).toBe(60);
    expect(service.available).toBe(false);
    expect(service.save).toHaveBeenCalled();

    ServiceItem.findOne
      .mockResolvedValueOnce(serviceDoc())
      .mockResolvedValueOnce(serviceDoc({ _id: SERVICE_ID_2, name: 'Beard Trim' }));
    const duplicate = await request(app)
      .put(`/api/services/catalog/${SERVICE_ID_1}`)
      .set(asUser(admin))
      .send({ name: 'Beard Trim' });

    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/already exists/i);
  });

  it('blocks deleting a service used by an active appointment', async () => {
    ServiceItem.findOne.mockResolvedValue(serviceDoc());
    Appointment.findOne.mockResolvedValue(appointmentDoc());

    const res = await request(app)
      .delete(`/api/services/catalog/${SERVICE_ID_1}`)
      .set(asUser(admin));

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/active appointment/i);
    expect(ServiceItem.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('deletes an unused service', async () => {
    ServiceItem.findOne.mockResolvedValue(serviceDoc());
    Appointment.findOne.mockResolvedValue(null);
    ServiceItem.findOneAndDelete.mockResolvedValue(serviceDoc());

    const res = await request(app)
      .delete(`/api/services/catalog/${SERVICE_ID_1}`)
      .set(asUser(admin));

    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Service deleted');
    expect(ServiceItem.findOneAndDelete).toHaveBeenCalledWith({
      _id: SERVICE_ID_1,
      businessId: BIZ_ID,
      branch: 'Main',
    });
  });
});

describe('staff schedules', () => {
  it('lists eligible staff with their schedules', async () => {
    User.find.mockReturnValue(userQuery([
      { _id: 'u-admin', name: 'Admin', role: 'admin' },
      { _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' },
      { _id: OTHER_USER_ID, name: 'Cashier', role: 'cashier' },
    ]));
    StaffSchedule.find.mockReturnValue({
      sort: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue([
          { staff: STAFF_ID, dayOfWeek: START_EAT_DAY, startTime: '09:00', endTime: '17:00', isOff: false },
        ]),
      }),
    });

    const res = await request(app).get('/api/services/staff').set(asUser(admin));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    const amin = res.body.staff.find((member) => member._id === STAFF_ID);
    expect(amin.name).toBe('Amina Stylist');
    expect(amin.schedule).toEqual([
      { dayOfWeek: START_EAT_DAY, startTime: '09:00', endTime: '17:00', isOff: false },
    ]);
    expect(res.body.staff.find((member) => member._id === OTHER_USER_ID)).toBeUndefined();
  });

  it('replaces a staff weekly schedule', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    StaffSchedule.deleteMany.mockResolvedValue({ deletedCount: 1 });
    StaffSchedule.insertMany.mockResolvedValue([]);

    const res = await request(app)
      .put(`/api/services/staff/${STAFF_ID}/schedule`)
      .set(asUser(admin))
      .send({
        days: [
          { dayOfWeek: 1, startTime: '09:00', endTime: '17:00', isOff: false },
          { dayOfWeek: 2, isOff: true },
        ],
      });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      staffId: STAFF_ID,
      staffName: 'Amina Stylist',
      schedule: [
        { dayOfWeek: 1, startTime: '09:00', endTime: '17:00', isOff: false },
        { dayOfWeek: 2, startTime: '09:00', endTime: '17:00', isOff: true },
      ],
    });
    expect(StaffSchedule.deleteMany).toHaveBeenCalledWith({
      businessId: BIZ_ID,
      branch: 'Main',
      staff: STAFF_ID,
    });
    const inserted = StaffSchedule.insertMany.mock.calls[0][0];
    expect(inserted).toHaveLength(2);
    expect(inserted[0]).toEqual(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      staff: STAFF_ID,
      staffName: 'Amina Stylist',
      dayOfWeek: 1,
    }));
  });

  it('validates schedule windows and duplicate days', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));

    const reversed = await request(app)
      .put(`/api/services/staff/${STAFF_ID}/schedule`)
      .set(asUser(admin))
      .send({ days: [{ dayOfWeek: 1, startTime: '17:00', endTime: '09:00' }] });
    expect(reversed.status).toBe(400);
    expect(reversed.body.message).toMatch(/end time must be after start time/i);

    const duplicate = await request(app)
      .put(`/api/services/staff/${STAFF_ID}/schedule`)
      .set(asUser(admin))
      .send({
        days: [
          { dayOfWeek: 1, startTime: '09:00', endTime: '17:00' },
          { dayOfWeek: 1, startTime: '10:00', endTime: '12:00' },
        ],
      });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/only be listed once/i);
    expect(StaffSchedule.deleteMany).not.toHaveBeenCalled();
  });

  it('rejects schedules for users who cannot take appointments', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: OTHER_USER_ID, name: 'Cashier', role: 'cashier' }));

    const res = await request(app)
      .put(`/api/services/staff/${OTHER_USER_ID}/schedule`)
      .set(asUser(admin))
      .send({ days: [{ dayOfWeek: 1, startTime: '09:00', endTime: '17:00' }] });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/cannot take service appointments/i);
  });
});

describe('appointments', () => {
  it('lists appointments with status, staff and date filters', async () => {
    Appointment.find.mockReturnValue(withSort([appointmentDoc()]));

    const res = await request(app)
      .get(`/api/services/appointments?status=scheduled&staff=${STAFF_ID}&date=2026-12-30`)
      .set(asUser(stylist));

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    const filter = Appointment.find.mock.calls[0][0];
    expect(filter).toEqual(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      status: 'scheduled',
      staff: STAFF_ID,
    }));
    expect(filter.startAt.$gte.toISOString()).toBe('2026-12-29T21:00:00.000Z');
    expect(filter.startAt.$lt.toISOString()).toBe('2026-12-30T21:00:00.000Z');
  });

  it('creates an appointment with computed totals and duration', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    ServiceItem.find.mockResolvedValue([
      serviceDoc(),
      serviceDoc({ _id: SERVICE_ID_2, name: 'Hair Coloring', price: 1200, durationMinutes: 90 }),
    ]);
    Appointment.findOne.mockResolvedValue(null);
    StaffSchedule.find.mockResolvedValue([]);
    Appointment.create.mockImplementation(async (payload) => ({
      ...payload,
      _id: APPOINTMENT_ID,
      appointmentNumber: 'APT-00001',
    }));

    const res = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }, { serviceId: SERVICE_ID_2 }],
        customerName: 'Jane Wanjiku',
        customerPhone: '0712345678',
        notes: 'Prefers morning slot',
      });

    expect(res.status).toBe(201);
    expect(res.body.appointmentNumber).toBe('APT-00001');
    const created = Appointment.create.mock.calls[0][0];
    expect(created).toEqual(expect.objectContaining({
      businessId: BIZ_ID,
      branch: 'Main',
      customer: null,
      customerName: 'Jane Wanjiku',
      customerPhone: '0712345678',
      staff: STAFF_ID,
      staffName: 'Amina Stylist',
      subtotal: 1700,
      total: 1700,
      totalDuration: 135,
      status: 'scheduled',
      createdBy: STAFF_ID,
      createdByName: 'Amina Stylist',
    }));
    expect(created.startAt).toEqual(START_AT);
    expect(created.endAt.toISOString()).toBe(new Date(START_AT.getTime() + 135 * 60000).toISOString());
    expect(created.items).toEqual([
      expect.objectContaining({ service: SERVICE_ID_1, name: 'Haircut', price: 500, durationMinutes: 45, quantity: 1, subtotal: 500 }),
      expect.objectContaining({ service: SERVICE_ID_2, name: 'Hair Coloring', price: 1200, durationMinutes: 90, quantity: 1, subtotal: 1200 }),
    ]);
  });

  it('rejects double-booking a stylist for an overlapping slot', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    ServiceItem.find.mockResolvedValue([serviceDoc()]);
    Appointment.findOne.mockResolvedValue(appointmentDoc());

    const res = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
        customerName: 'John Doe',
      });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already booked/i);
    expect(Appointment.create).not.toHaveBeenCalled();
  });

  it('rejects bookings outside the stylist working schedule or on a day off', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    ServiceItem.find.mockResolvedValue([serviceDoc()]);
    Appointment.findOne.mockResolvedValue(null);
    StaffSchedule.find.mockResolvedValue([
      { dayOfWeek: START_EAT_DAY, startTime: '09:00', endTime: '17:00', isOff: false },
    ]);

    const evening = new Date('2026-12-30T15:00:00.000Z'); // 18:00 EAT
    const outside = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: evening.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
      });
    expect(outside.status).toBe(400);
    expect(outside.body.message).toMatch(/not available/i);

    StaffSchedule.find.mockResolvedValue([
      { dayOfWeek: START_EAT_DAY, startTime: '09:00', endTime: '17:00', isOff: true },
    ]);
    const offDay = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
      });
    expect(offDay.status).toBe(400);
    expect(offDay.body.message).toMatch(/not available/i);
    expect(Appointment.create).not.toHaveBeenCalled();
  });

  it('accepts bookings that fit inside a working schedule', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    ServiceItem.find.mockResolvedValue([serviceDoc()]);
    Appointment.findOne.mockResolvedValue(null);
    StaffSchedule.find.mockResolvedValue([
      { dayOfWeek: START_EAT_DAY, startTime: '09:00', endTime: '17:00', isOff: false },
    ]);
    Appointment.create.mockImplementation(async (payload) => ({ ...payload, _id: APPOINTMENT_ID }));

    const res = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
      });

    expect(res.status).toBe(201);
  });

  it('rejects duplicate or unavailable services in a booking', async () => {
    User.findOne.mockReturnValue(userQuery({ _id: STAFF_ID, name: 'Amina Stylist', role: 'stylist' }));
    ServiceItem.find.mockResolvedValue([serviceDoc()]);

    const duplicate = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }, { serviceId: SERVICE_ID_1 }],
      });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.message).toMatch(/only be added once/i);

    ServiceItem.find.mockResolvedValue([serviceDoc({ available: false })]);
    const unavailable = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
      });
    expect(unavailable.status).toBe(400);
    expect(unavailable.body.message).toMatch(/unavailable/i);

    ServiceItem.find.mockResolvedValue([]);
    const missing = await request(app)
      .post('/api/services/appointments')
      .set(asUser(stylist))
      .send({
        staffId: STAFF_ID,
        startAt: START_AT.toISOString(),
        items: [{ serviceId: SERVICE_ID_1 }],
      });
    expect(missing.status).toBe(404);
  });

  it('reschedules an appointment and recomputes the end time', async () => {
    const appointment = appointmentDoc({ status: 'scheduled' });
    Appointment.findOne
      .mockResolvedValueOnce(appointment)
      .mockResolvedValueOnce(null);
    StaffSchedule.find.mockResolvedValue([]);
    const newStart = new Date('2026-12-31T08:00:00.000Z');

    const res = await request(app)
      .put(`/api/services/appointments/${APPOINTMENT_ID}`)
      .set(asUser(stylist))
      .send({ startAt: newStart.toISOString(), notes: 'Moved to Thursday' });

    expect(res.status).toBe(200);
    expect(appointment.startAt).toEqual(newStart);
    expect(appointment.endAt).toEqual(new Date(newStart.getTime() + 45 * 60000));
    expect(appointment.notes).toBe('Moved to Thursday');
    expect(appointment.save).toHaveBeenCalled();
  });

  it('blocks editing an appointment that is already in progress or closed', async () => {
    Appointment.findOne.mockResolvedValue(appointmentDoc({ status: 'completed' }));

    const res = await request(app)
      .put(`/api/services/appointments/${APPOINTMENT_ID}`)
      .set(asUser(stylist))
      .send({ notes: 'Too late' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/scheduled or confirmed/i);
  });

  it('moves appointments through status transitions and stamps timestamps', async () => {
    const scheduled = appointmentDoc({ status: 'scheduled' });
    Appointment.findOne.mockResolvedValueOnce(scheduled);
    const confirmed = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'confirmed' });
    expect(confirmed.status).toBe(200);
    expect(scheduled.status).toBe('confirmed');
    expect(scheduled.confirmedAt).toBeInstanceOf(Date);

    const confirmedDoc = appointmentDoc({ status: 'confirmed' });
    Appointment.findOne.mockResolvedValueOnce(confirmedDoc);
    const started = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'in_progress' });
    expect(started.status).toBe(200);
    expect(confirmedDoc.status).toBe('in_progress');
    expect(confirmedDoc.startedAt).toBeInstanceOf(Date);

    const scheduledNoShow = appointmentDoc({ status: 'scheduled' });
    Appointment.findOne.mockResolvedValueOnce(scheduledNoShow);
    const noShow = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'no_show' });
    expect(noShow.status).toBe(200);
    expect(scheduledNoShow.noShowAt).toBeInstanceOf(Date);
  });

  it('requires settlement instead of direct completion and rejects invalid transitions', async () => {
    Appointment.findOne.mockResolvedValue(appointmentDoc({ status: 'in_progress' }));
    const direct = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'completed' });
    expect(direct.status).toBe(400);
    expect(direct.body.message).toMatch(/collect payment/i);

    Appointment.findOne.mockResolvedValue(appointmentDoc({ status: 'completed' }));
    const closed = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'cancelled' });
    expect(closed.status).toBe(400);
    expect(closed.body.message).toMatch(/cannot move appointment/i);

    const unknown = await request(app)
      .patch(`/api/services/appointments/${APPOINTMENT_ID}/status`)
      .set(asUser(stylist))
      .send({ status: 'flying' });
    expect(unknown.status).toBe(422);
  });
});

describe('appointment settlement', () => {
  let session;

  beforeEach(() => {
    session = makeSession();
    jest.spyOn(mongoose, 'startSession').mockResolvedValue(session);
    Sale.create.mockImplementation(async ([payload]) => [{
      ...payload,
      _id: SALE_ID,
      receiptNumber: 'POS-00001',
      createdAt: new Date('2026-12-30T12:00:00Z'),
    }]);
    Payment.create.mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('settles an active appointment with cash and records a service sale', async () => {
    const appointment = appointmentDoc({ status: 'in_progress' });
    Appointment.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(appointment) });
    Appointment.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...appointment,
      ...update.$set,
    }));

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(201);
    expect(res.body.appointment).toEqual(expect.objectContaining({
      status: 'completed',
      paymentStatus: 'paid',
      paymentMethod: 'cash',
      receiptNumber: 'POS-00001',
      sale: SALE_ID,
    }));
    expect(res.body.appointment.completedAt).toBeTruthy();
    expect(session.commitTransaction).toHaveBeenCalled();

    const [saleDocs, saleOptions] = Sale.create.mock.calls[0];
    expect(saleOptions).toEqual({ session });
    expect(saleDocs[0]).toEqual(expect.objectContaining({
      _id: expect.anything(),
      businessId: BIZ_ID,
      source: 'service',
      appointment: APPOINTMENT_ID,
      subtotal: 500,
      grandTotal: 500,
      vatAmount: 0,
      paymentMethod: 'cash',
      cashier: STAFF_ID,
      cashierName: 'Amina Stylist',
      customer: null,
      customerName: 'Walk-in',
      branch: 'Main',
    }));
    expect(saleDocs[0].items).toEqual([
      expect.objectContaining({
        product: null,
        menuItem: null,
        service: SERVICE_ID_1,
        name: 'Haircut',
        price: 500,
        costPrice: 0,
        quantity: 1,
        subtotal: 500,
      }),
    ]);

    expect(Payment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        sale: SALE_ID,
        type: 'sale',
        method: 'cash',
        amount: 500,
        cashier: STAFF_ID,
        notes: 'Service appointment APT-00001',
      }),
    ], { session });

    expect(Appointment.findOneAndUpdate).toHaveBeenCalledWith(
      {
        _id: APPOINTMENT_ID,
        businessId: BIZ_ID,
        branch: 'Main',
        status: { $in: ['scheduled', 'confirmed', 'in_progress'] },
        paymentStatus: { $ne: 'paid' },
        sale: null,
      },
      {
        $set: expect.objectContaining({
          status: 'completed',
          paymentStatus: 'paid',
          paymentMethod: 'cash',
          sale: SALE_ID,
          receiptNumber: 'POS-00001',
          settledBy: STAFF_ID,
          settledByName: 'Amina Stylist',
        }),
      },
      { session, new: true }
    );
  });

  it('rejects a payment method disabled in business settings', async () => {
    enableServices(true, { gatewayCard: false });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'card' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/disabled/i);
    expect(Sale.create).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('requires a customer when business settings demand one', async () => {
    enableServices(true, { requireCustomerOnSale: true });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/customer must be selected/i);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('records customer loyalty and purchase history on settlement', async () => {
    const appointment = appointmentDoc({ status: 'confirmed' });
    Appointment.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(appointment) });
    Appointment.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...appointment,
      ...update.$set,
    }));
    const customer = {
      _id: CUSTOMER_ID,
      name: 'Jane Wanjiku',
      loyaltyPoints: 10,
      totalSpend: 100,
      totalVisits: 1,
      purchaseHistory: [],
      save: jest.fn().mockResolvedValue(undefined),
    };
    Customer.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(customer),
    });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'cash', customerId: CUSTOMER_ID });

    expect(res.status).toBe(201);
    expect(customer.loyaltyPoints).toBe(60);
    expect(customer.totalSpend).toBe(600);
    expect(customer.totalVisits).toBe(2);
    expect(customer.purchaseHistory).toHaveLength(1);
    expect(customer.purchaseHistory[0].items).toBe('Haircut');
    expect(customer.save).toHaveBeenCalledWith({ session });
    expect(Sale.create.mock.calls[0][0][0]).toEqual(expect.objectContaining({
      customer: CUSTOMER_ID,
      customerName: 'Jane Wanjiku',
    }));
  });

  it('settles an appointment with a verified M-Pesa payment and claims it once', async () => {
    const appointment = appointmentDoc({ status: 'in_progress' });
    Appointment.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(appointment) });
    Appointment.findOneAndUpdate.mockImplementation(async (_filter, update) => ({
      ...appointment,
      ...update.$set,
    }));
    const entry = { _id: 'cb1', amount: 500, mpesaRef: 'SFE123ABC', status: 'success' };
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(entry),
    });
    MpesaCallback.findOneAndUpdate.mockResolvedValue({ ...entry, saleId: SALE_ID });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: 'ws_CO_123' });

    expect(res.status).toBe(201);
    expect(MpesaCallback.findOne).toHaveBeenCalledWith(expect.objectContaining({
      checkoutRequestId: 'ws_CO_123',
      status: 'success',
      purpose: 'sale',
      saleId: null,
    }));
    expect(MpesaCallback.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 'cb1', status: 'success', saleId: null }),
      expect.objectContaining({ $set: expect.objectContaining({ saleId: expect.anything() }) }),
      expect.objectContaining({ session, new: true })
    );
    const saleDoc = Sale.create.mock.calls[0][0][0];
    expect(saleDoc.paymentMethod).toBe('mpesa');
    expect(saleDoc.mpesaRef).toBe('SFE123ABC');
    expect(saleDoc.mpesaChargedAmount).toBe(500);
    expect(saleDoc.roundingAdjustment).toBe(0);
    expect(res.body.appointment.mpesaRef).toBe('SFE123ABC');
    expect(Payment.create).toHaveBeenCalledWith([
      expect.objectContaining({
        method: 'mpesa',
        mpesaRef: 'SFE123ABC',
        checkoutRequestId: 'ws_CO_123',
      }),
    ], { session });
  });

  it('rejects M-Pesa settlement without a verified payment', async () => {
    Appointment.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(appointmentDoc({ status: 'in_progress' })),
    });
    MpesaCallback.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(null),
    });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'mpesa', mpesaCheckoutRequestId: 'ws_CO_missing' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/could not be verified/i);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('rejects settling an appointment twice', async () => {
    Appointment.findOne.mockReturnValue({
      session: jest.fn().mockResolvedValue(appointmentDoc({ status: 'completed', paymentStatus: 'paid', sale: SALE_ID })),
    });

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already been settled/i);
    expect(Sale.create).not.toHaveBeenCalled();
  });

  it('reports a conflict when another request settles the appointment first', async () => {
    const appointment = appointmentDoc({ status: 'in_progress' });
    Appointment.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(appointment) });
    Appointment.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .post(`/api/services/appointments/${APPOINTMENT_ID}/settle`)
      .set(asUser(stylist))
      .send({ paymentMethod: 'cash' });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already settled or is no longer open/i);
    expect(session.abortTransaction).toHaveBeenCalled();
  });
});
