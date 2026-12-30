const express = require('express');
const mongoose = require('mongoose');
const router = express.Router();
const { z } = require('zod');
const ServiceItem = require('../models/ServiceItem');
const StaffSchedule = require('../models/StaffSchedule');
const Appointment = require('../models/Appointment');
const Sale = require('../models/Sale');
const Payment = require('../models/Payment');
const Customer = require('../models/Customer');
const User = require('../models/User');
const BusinessSetting = require('../models/BusinessSetting');
const { protect } = require('../middleware/auth');
const { requirePermission, requireModule } = require('../middleware/permissions');
const { validateBody, validateParams, validateQuery } = require('../middleware/zodValidate');
const { resolvePermissions } = require('../config/roles');
const { tenantFilter, businessIdOf } = require('../utils/tenant');
const { round2, toCents, fromCents, multiplyCents, sumCents, expectedStkAmount } = require('../utils/money');
const { withTransaction } = require('../utils/transaction');
const { claimMpesaPayment } = require('../utils/mpesaClaim');
const { escapeRegex } = require('../utils/pagination');
const logger = require('../utils/logger');
const {
  objectId,
  requiredNumber,
  searchParam,
  boolish,
  emptyToUndefined,
} = require('../validators/common');

const ACTIVE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress'];
const SETTLEABLE_APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress'];
const APPOINTMENT_STATUSES = ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'];
const APPOINTMENT_TRANSITIONS = new Set([
  'scheduled->confirmed',
  'scheduled->in_progress',
  'scheduled->cancelled',
  'scheduled->no_show',
  'confirmed->in_progress',
  'confirmed->cancelled',
  'confirmed->no_show',
  'in_progress->cancelled',
]);

const GATEWAY_FOR_METHOD = {
  cash: 'gatewayCash',
  card: 'gatewayCard',
  mpesa: 'gatewayMpesa',
};

const HHMM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const EAT_OFFSET_MS = 3 * 60 * 60 * 1000;

const withSession = (query, session) => (
  query && typeof query.session === 'function' ? query.session(session) : query
);

const routeError = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const sendError = (res, err, fallback = 'Request failed') => {
  const status = err.statusCode || err.status || 500;
  return res.status(status).json({ message: err.message || fallback });
};

const optionalText = (max) => z.preprocess(
  emptyToUndefined,
  z.string().trim().max(max).optional()
);

const optionalObjectId = z.preprocess(emptyToUndefined, objectId.optional());

const parseHHMMToMinutes = (value) => {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  return hours * 60 + minutes;
};

const eatParts = (date) => {
  const shifted = new Date(new Date(date).getTime() + EAT_OFFSET_MS);
  return {
    dayOfWeek: shifted.getUTCDay(),
    minutes: shifted.getUTCHours() * 60 + shifted.getUTCMinutes(),
    dateKey: shifted.toISOString().slice(0, 10),
  };
};

const dateTimeInput = z.string()
  .trim()
  .min(1, 'Start time is required')
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'Start time must be a valid date/time')
  .transform((value) => new Date(value));

const idParamsSchema = z.object({ id: objectId });

const catalogCreateSchema = z.object({
  name: z.string().trim().min(1, 'Service name is required').max(120),
  description: z.string().trim().max(500).optional(),
  category: z.string().trim().min(1, 'Category is required').max(60).optional(),
  price: requiredNumber({ min: 0, message: 'Price must be a non-negative number' }),
  durationMinutes: requiredNumber({
    min: 5,
    max: 480,
    int: true,
    message: 'Duration must be a whole number between 5 and 480 minutes',
  }),
  available: z.boolean().optional(),
}).strip();

const catalogUpdateSchema = catalogCreateSchema.partial();

const catalogQuerySchema = z.object({
  category: optionalText(60),
  search: searchParam,
  available: z.preprocess(emptyToUndefined, boolish.optional()),
}).strip();

const scheduleDaySchema = z.object({
  dayOfWeek: requiredNumber({
    min: 0,
    max: 6,
    int: true,
    message: 'Day of week must be a whole number between 0 and 6',
  }),
  startTime: z.preprocess(emptyToUndefined, z.string().trim().regex(HHMM_PATTERN, 'Start time must be HH:MM').optional()),
  endTime: z.preprocess(emptyToUndefined, z.string().trim().regex(HHMM_PATTERN, 'End time must be HH:MM').optional()),
  isOff: z.boolean().optional(),
}).strip();

const scheduleUpdateSchema = z.object({
  days: z.array(scheduleDaySchema).max(7, 'A week has at most 7 days'),
}).strip();

const appointmentItemSchema = z.object({
  serviceId: objectId,
  quantity: z.number().int('Quantity must be a whole number').min(1, 'Quantity must be at least 1').max(10, 'Quantity must be 10 or fewer').optional(),
}).strip();

const appointmentCreateSchema = z.object({
  staffId: objectId,
  startAt: dateTimeInput,
  items: z.array(appointmentItemSchema).min(1, 'Add at least one service').max(10),
  customerId: optionalObjectId,
  customerName: optionalText(120),
  customerPhone: optionalText(40),
  notes: optionalText(500),
}).strip();

const appointmentUpdateSchema = z.object({
  staffId: objectId.optional(),
  startAt: dateTimeInput.optional(),
  items: z.array(appointmentItemSchema).min(1, 'Add at least one service').max(10).optional(),
  customerId: optionalObjectId,
  customerName: optionalText(120),
  customerPhone: optionalText(40),
  notes: optionalText(500),
}).strip();

const appointmentStatusSchema = z.object({
  status: z.enum(APPOINTMENT_STATUSES),
}).strip();

const appointmentSettleSchema = z.object({
  paymentMethod: z.enum(['cash', 'card', 'mpesa']),
  mpesaCheckoutRequestId: z.string().trim().max(200).optional(),
  customerId: optionalObjectId,
}).strip();

const appointmentListQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.enum(APPOINTMENT_STATUSES).optional()),
  active: z.preprocess(emptyToUndefined, boolish.optional()),
  staff: optionalObjectId,
  date: optionalText(10),
}).strip();

router.use(protect, requireModule('services'), requirePermission('services_manage'));

async function resolveStaff(req, staffId) {
  const staff = await User.findOne(tenantFilter(req.user, { _id: staffId, isActive: { $ne: false } }))
    .select('name role permissions branch')
    .lean();
  if (!staff) throw routeError(404, 'Staff member not found');
  if (!resolvePermissions(staff.role, staff.permissions).includes('services_manage')) {
    throw routeError(400, 'Selected staff member cannot take service appointments');
  }
  return staff;
}

async function buildAppointmentLines(req, itemInputs) {
  const ids = itemInputs.map((item) => String(item.serviceId));
  if (new Set(ids).size !== ids.length) {
    throw routeError(400, 'Each service can only be added once to an appointment');
  }
  const services = await ServiceItem.find(tenantFilter(req.user, { _id: { $in: ids } }));
  const byId = new Map((services || []).map((service) => [String(service._id), service]));

  const lines = itemInputs.map((input) => {
    const service = byId.get(String(input.serviceId));
    if (!service) throw routeError(404, 'One or more services were not found');
    if (service.available === false) {
      throw routeError(400, `"${service.name}" is currently unavailable`);
    }
    const quantity = input.quantity || 1;
    const subtotalCents = multiplyCents(toCents(service.price), quantity);
    return {
      service: service._id,
      name: service.name,
      price: round2(service.price),
      durationMinutes: service.durationMinutes,
      quantity,
      subtotal: fromCents(subtotalCents),
    };
  });

  const subtotal = fromCents(sumCents(lines.map((line) => toCents(line.subtotal))));
  const totalDuration = lines.reduce((sum, line) => sum + line.durationMinutes * line.quantity, 0);
  return { lines, subtotal, total: subtotal, totalDuration };
}

async function assertStaffAvailable(req, { staffId, staffName, startAt, endAt, excludeId = null }) {
  const startParts = eatParts(startAt);
  const endParts = eatParts(endAt);
  if (endParts.dateKey !== startParts.dateKey) {
    throw routeError(400, 'Appointments cannot run past midnight');
  }

  const conflictFilter = tenantFilter(req.user, {
    staff: staffId,
    status: { $in: ACTIVE_APPOINTMENT_STATUSES },
    startAt: { $lt: endAt },
    endAt: { $gt: startAt },
  });
  if (excludeId) conflictFilter._id = { $ne: excludeId };
  const conflict = await Appointment.findOne(conflictFilter);
  if (conflict) {
    throw routeError(409, `${staffName || 'This stylist'} is already booked for that time slot`);
  }

  const scheduleRows = await StaffSchedule.find(tenantFilter(req.user, { staff: staffId }));
  if (!scheduleRows || scheduleRows.length === 0) return;

  const workingWindows = scheduleRows
    .filter((row) => row.dayOfWeek === startParts.dayOfWeek && row.isOff !== true)
    .map((row) => ({
      start: parseHHMMToMinutes(row.startTime || '09:00'),
      end: parseHHMMToMinutes(row.endTime || '17:00'),
    }));
  const fits = workingWindows.some(
    (window) => startParts.minutes >= window.start && endParts.minutes <= window.end
  );
  if (!fits) {
    throw routeError(400, `${staffName || 'Stylist'} is not available at that time`);
  }
}

// ── Catalog ──────────────────────────────────────────────────────────────────

router.get('/catalog', validateQuery(catalogQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user);
    if (req.query.category) filter.category = req.query.category;
    if (req.query.search) {
      filter.name = { $regex: escapeRegex(req.query.search), $options: 'i' };
    }
    if (req.query.available !== undefined) filter.available = req.query.available;

    const services = await ServiceItem.find(filter).sort({ category: 1, name: 1 });
    res.json({ services, total: services.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/catalog', validateBody(catalogCreateSchema), async (req, res) => {
  try {
    const duplicate = await ServiceItem.findOne(tenantFilter(req.user, {
      name: { $regex: `^${escapeRegex(req.body.name)}$`, $options: 'i' },
    }));
    if (duplicate) return res.status(400).json({ message: 'A service with this name already exists' });

    const service = await ServiceItem.create({
      businessId: businessIdOf(req.user),
      branch: req.user.branch || 'Nairobi Main Branch',
      name: req.body.name,
      description: req.body.description || '',
      category: req.body.category || 'General',
      price: round2(req.body.price),
      durationMinutes: req.body.durationMinutes,
      available: req.body.available !== undefined ? req.body.available : true,
    });
    res.status(201).json(service);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/catalog/:id', validateParams(idParamsSchema), validateBody(catalogUpdateSchema), async (req, res) => {
  try {
    const service = await ServiceItem.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!service) return res.status(404).json({ message: 'Service not found' });

    if (req.body.name && req.body.name !== service.name) {
      const duplicate = await ServiceItem.findOne(tenantFilter(req.user, {
        name: { $regex: `^${escapeRegex(req.body.name)}$`, $options: 'i' },
        _id: { $ne: service._id },
      }));
      if (duplicate) return res.status(400).json({ message: 'A service with this name already exists' });
      service.name = req.body.name;
    }
    if (req.body.description !== undefined) service.description = req.body.description;
    if (req.body.category !== undefined) service.category = req.body.category || 'General';
    if (req.body.price !== undefined) service.price = round2(req.body.price);
    if (req.body.durationMinutes !== undefined) service.durationMinutes = req.body.durationMinutes;
    if (req.body.available !== undefined) service.available = req.body.available;

    await service.save();
    res.json(service);
  } catch (err) {
    sendError(res, err);
  }
});

router.delete('/catalog/:id', validateParams(idParamsSchema), async (req, res) => {
  try {
    const service = await ServiceItem.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const activeAppointment = await Appointment.findOne(tenantFilter(req.user, {
      'items.service': service._id,
      status: { $in: ACTIVE_APPOINTMENT_STATUSES },
    }));
    if (activeAppointment) {
      return res.status(409).json({ message: 'Cannot delete a service used by an active appointment' });
    }

    await ServiceItem.findOneAndDelete(tenantFilter(req.user, { _id: service._id }));
    res.json({ message: 'Service deleted' });
  } catch (err) {
    sendError(res, err);
  }
});

// ── Staff schedules ──────────────────────────────────────────────────────────

router.get('/staff', async (req, res) => {
  try {
    const users = await User.find(tenantFilter(req.user, { isActive: { $ne: false } }))
      .select('name role permissions branch')
      .lean();
    const eligible = (users || []).filter((member) => (
      resolvePermissions(member.role, member.permissions).includes('services_manage')
    ));

    const schedules = await StaffSchedule.find(tenantFilter(req.user)).sort({ dayOfWeek: 1 }).lean();
    const byStaff = new Map();
    for (const row of schedules || []) {
      const key = String(row.staff);
      if (!byStaff.has(key)) byStaff.set(key, []);
      byStaff.get(key).push({
        dayOfWeek: row.dayOfWeek,
        startTime: row.startTime || '09:00',
        endTime: row.endTime || '17:00',
        isOff: row.isOff === true,
      });
    }

    const staff = eligible.map((member) => ({
      _id: member._id,
      name: member.name,
      role: member.role,
      schedule: byStaff.get(String(member._id)) || [],
    }));
    res.json({ staff, total: staff.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/staff/:id/schedule', validateParams(idParamsSchema), validateBody(scheduleUpdateSchema), async (req, res) => {
  try {
    const staff = await User.findOne(tenantFilter(req.user, { _id: req.params.id, isActive: { $ne: false } }))
      .select('name role permissions branch')
      .lean();
    if (!staff) return res.status(404).json({ message: 'Staff member not found' });
    if (!resolvePermissions(staff.role, staff.permissions).includes('services_manage')) {
      return res.status(400).json({ message: 'Selected user cannot take service appointments' });
    }

    const seenDays = new Set();
    const docs = (req.body.days || []).map((day) => {
      if (seenDays.has(day.dayOfWeek)) {
        throw routeError(400, 'Each day of the week can only be listed once');
      }
      seenDays.add(day.dayOfWeek);

      const isOff = day.isOff === true;
      const startTime = day.startTime || '09:00';
      const endTime = day.endTime || '17:00';
      if (!isOff) {
        if (!day.startTime || !day.endTime) {
          throw routeError(400, 'Start and end time are required for working days');
        }
        if (parseHHMMToMinutes(startTime) >= parseHHMMToMinutes(endTime)) {
          throw routeError(400, 'End time must be after start time');
        }
      }
      return {
        businessId: businessIdOf(req.user),
        branch: req.user.branch || 'Nairobi Main Branch',
        staff: staff._id,
        staffName: staff.name || '',
        dayOfWeek: day.dayOfWeek,
        startTime,
        endTime,
        isOff,
      };
    });

    await StaffSchedule.deleteMany(tenantFilter(req.user, { staff: staff._id }));
    if (docs.length > 0) await StaffSchedule.insertMany(docs);

    const schedule = docs
      .map(({ dayOfWeek, startTime, endTime, isOff }) => ({ dayOfWeek, startTime, endTime, isOff }))
      .sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    res.json({ staffId: staff._id, staffName: staff.name || '', schedule });
  } catch (err) {
    sendError(res, err);
  }
});

// ── Appointments ─────────────────────────────────────────────────────────────

router.get('/appointments', validateQuery(appointmentListQuerySchema), async (req, res) => {
  try {
    const filter = tenantFilter(req.user);
    if (req.query.status) filter.status = req.query.status;
    else if (req.query.active) filter.status = { $in: ACTIVE_APPOINTMENT_STATUSES };
    if (req.query.staff) filter.staff = req.query.staff;
    if (req.query.date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.query.date)) {
        return res.status(400).json({ message: 'Date must be formatted as YYYY-MM-DD' });
      }
      const dayStart = new Date(`${req.query.date}T00:00:00+03:00`);
      if (Number.isNaN(dayStart.getTime())) {
        return res.status(400).json({ message: 'Date must be formatted as YYYY-MM-DD' });
      }
      const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
      filter.startAt = { $gte: dayStart, $lt: dayEnd };
    }

    const appointments = await Appointment.find(filter).sort({ startAt: 1, _id: 1 });
    res.json({ appointments, total: appointments.length });
  } catch (err) {
    sendError(res, err);
  }
});

router.get('/appointments/:id', validateParams(idParamsSchema), async (req, res) => {
  try {
    const appointment = await Appointment.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });
    res.json(appointment);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/appointments', validateBody(appointmentCreateSchema), async (req, res) => {
  try {
    const staff = await resolveStaff(req, req.body.staffId);
    const { lines, subtotal, total, totalDuration } = await buildAppointmentLines(req, req.body.items);
    const startAt = req.body.startAt;
    const endAt = new Date(startAt.getTime() + totalDuration * 60000);
    await assertStaffAvailable(req, {
      staffId: staff._id,
      staffName: staff.name,
      startAt,
      endAt,
    });

    const appointment = await Appointment.create({
      businessId: businessIdOf(req.user),
      branch: req.user.branch || 'Nairobi Main Branch',
      customer: req.body.customerId || null,
      customerName: req.body.customerName || 'Walk-in',
      customerPhone: req.body.customerPhone || '',
      staff: staff._id,
      staffName: staff.name || '',
      items: lines,
      subtotal,
      total,
      totalDuration,
      startAt,
      endAt,
      notes: req.body.notes || '',
      status: 'scheduled',
      createdBy: req.user._id,
      createdByName: req.user.name || '',
    });
    res.status(201).json(appointment);
  } catch (err) {
    sendError(res, err);
  }
});

router.put('/appointments/:id', validateParams(idParamsSchema), validateBody(appointmentUpdateSchema), async (req, res) => {
  try {
    const appointment = await Appointment.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });
    if (!['scheduled', 'confirmed'].includes(appointment.status)) {
      return res.status(409).json({ message: 'Only scheduled or confirmed appointments can be edited' });
    }

    let lines = appointment.items;
    let { subtotal, total, totalDuration } = appointment;
    if (req.body.items !== undefined) {
      const built = await buildAppointmentLines(req, req.body.items);
      lines = built.lines;
      subtotal = built.subtotal;
      total = built.total;
      totalDuration = built.totalDuration;
    }

    let staff = { _id: appointment.staff, name: appointment.staffName || '' };
    const staffChanged = req.body.staffId && String(req.body.staffId) !== String(appointment.staff);
    if (staffChanged) staff = await resolveStaff(req, req.body.staffId);

    const startAt = req.body.startAt || appointment.startAt;
    const endAt = new Date(new Date(startAt).getTime() + totalDuration * 60000);
    if (staffChanged || req.body.startAt !== undefined || req.body.items !== undefined) {
      await assertStaffAvailable(req, {
        staffId: staff._id,
        staffName: staff.name,
        startAt: new Date(startAt),
        endAt,
        excludeId: appointment._id,
      });
    }

    appointment.staff = staff._id;
    appointment.staffName = staff.name || '';
    appointment.items = lines;
    appointment.subtotal = subtotal;
    appointment.total = total;
    appointment.totalDuration = totalDuration;
    appointment.startAt = startAt;
    appointment.endAt = endAt;
    if (req.body.customerId !== undefined) appointment.customer = req.body.customerId || null;
    if (req.body.customerName !== undefined) appointment.customerName = req.body.customerName || 'Walk-in';
    if (req.body.customerPhone !== undefined) appointment.customerPhone = req.body.customerPhone || '';
    if (req.body.notes !== undefined) appointment.notes = req.body.notes || '';

    await appointment.save();
    res.json(appointment);
  } catch (err) {
    sendError(res, err);
  }
});

router.patch('/appointments/:id/status', validateParams(idParamsSchema), validateBody(appointmentStatusSchema), async (req, res) => {
  try {
    const appointment = await Appointment.findOne(tenantFilter(req.user, { _id: req.params.id }));
    if (!appointment) return res.status(404).json({ message: 'Appointment not found' });

    const nextStatus = req.body.status;
    if (nextStatus === 'completed') {
      return res.status(400).json({ message: 'Collect payment to complete the appointment' });
    }
    if (!APPOINTMENT_TRANSITIONS.has(`${appointment.status}->${nextStatus}`)) {
      return res.status(400).json({ message: `Cannot move appointment from ${appointment.status} to ${nextStatus}` });
    }

    const now = new Date();
    appointment.status = nextStatus;
    if (nextStatus === 'confirmed') appointment.confirmedAt = now;
    if (nextStatus === 'in_progress') appointment.startedAt = now;
    if (nextStatus === 'cancelled') appointment.cancelledAt = now;
    if (nextStatus === 'no_show') appointment.noShowAt = now;

    await appointment.save();
    res.json(appointment);
  } catch (err) {
    sendError(res, err);
  }
});

router.post('/appointments/:id/settle', validateParams(idParamsSchema), validateBody(appointmentSettleSchema), async (req, res) => {
  try {
    const { paymentMethod, customerId } = req.body;
    const businessSettings = await BusinessSetting.findOne(tenantFilter(req.user))
      .select('gatewayCash gatewayCard gatewayMpesa requireCustomerOnSale')
      .lean();
    if (businessSettings && businessSettings[GATEWAY_FOR_METHOD[paymentMethod]] === false) {
      return res.status(400).json({ message: `${paymentMethod} payments are disabled in business settings.` });
    }
    if (businessSettings?.requireCustomerOnSale === true && !customerId) {
      return res.status(400).json({ message: 'A customer must be selected for every sale.' });
    }

    const { updatedAppointment, createdSale } = await withTransaction(async (session) => {
      const appointment = await withSession(
        Appointment.findOne(tenantFilter(req.user, { _id: req.params.id })),
        session
      );
      if (!appointment) throw routeError(404, 'Appointment not found');
      if (appointment.status === 'completed' || appointment.paymentStatus === 'paid' || appointment.sale) {
        throw routeError(409, 'Appointment has already been settled');
      }
      if (!SETTLEABLE_APPOINTMENT_STATUSES.includes(appointment.status)) {
        throw routeError(400, 'Only active appointments can be settled');
      }

      let customer = null;
      if (customerId) {
        customer = await withSession(
          Customer.findOne({ _id: customerId, ...tenantFilter(req.user) }),
          session
        );
        if (!customer) throw routeError(404, 'Customer not found');
      }

      const businessId = businessIdOf(req.user);
      const saleId = new mongoose.Types.ObjectId();
      const subtotal = round2(appointment.subtotal);
      const grandTotal = round2(appointment.total);
      const grandTotalCents = toCents(grandTotal);
      const items = (appointment.items || []).map((item) => ({
        product: null,
        menuItem: null,
        service: item.service,
        name: item.name,
        sku: '',
        price: round2(item.price),
        costPrice: 0,
        quantity: item.quantity,
        subtotal: round2(item.subtotal),
      }));

      let saleMpesaRef;
      let mpesaChargedAmount = null;
      let roundingAdjustment = 0;
      if (paymentMethod === 'mpesa') {
        saleMpesaRef = await claimMpesaPayment({
          checkoutRequestId: req.body.mpesaCheckoutRequestId,
          expectedAmount: grandTotal,
          saleId,
          req,
          session,
        });
        mpesaChargedAmount = expectedStkAmount(grandTotal);
        roundingAdjustment = round2(mpesaChargedAmount - grandTotal);
      }

      const branch = appointment.branch || req.user.branch || 'Nairobi Main Branch';
      const [createdSale] = await Sale.create([{
        _id: saleId,
        businessId,
        source: 'service',
        appointment: appointment._id,
        items,
        subtotal,
        vatAmount: 0,
        vatRate: 0,
        discount: 0,
        pointsRedeemed: 0,
        grandTotal,
        paymentMethod,
        mpesaRef: saleMpesaRef,
        mpesaChargedAmount,
        roundingAdjustment,
        splitPayments: [],
        cashier: req.user._id,
        cashierName: req.user.name,
        customer: customerId || null,
        customerName: customer ? customer.name : 'Walk-in',
        branch,
      }], { session });

      await Payment.create([{
        businessId,
        branch,
        sale: createdSale._id || saleId,
        type: 'sale',
        method: paymentMethod,
        amount: grandTotal,
        mpesaRef: saleMpesaRef || null,
        checkoutRequestId: paymentMethod === 'mpesa' ? req.body.mpesaCheckoutRequestId : null,
        cashier: req.user._id,
        cashierName: req.user.name,
        notes: `Service appointment ${appointment.appointmentNumber || appointment._id}`,
      }], { session });

      if (customer) {
        const pointsEarned = Math.floor(grandTotalCents / 1000);
        customer.loyaltyPoints += pointsEarned;
        customer.totalSpend = fromCents(toCents(customer.totalSpend) + grandTotalCents);
        customer.totalVisits += 1;
        customer.purchaseHistory.push({
          saleId: createdSale._id || saleId,
          amount: grandTotal,
          items: items.map((item) => item.name).join(', '),
        });
        customer.lastPurchase = new Date();
        await customer.save({ session });
      }

      const now = new Date();
      const updatedAppointment = await withSession(
        Appointment.findOneAndUpdate(
          {
            _id: appointment._id,
            ...tenantFilter(req.user),
            status: { $in: SETTLEABLE_APPOINTMENT_STATUSES },
            paymentStatus: { $ne: 'paid' },
            sale: null,
          },
          {
            $set: {
              status: 'completed',
              completedAt: now,
              paymentStatus: 'paid',
              paymentMethod,
              sale: createdSale._id || saleId,
              receiptNumber: createdSale.receiptNumber || '',
              mpesaRef: saleMpesaRef || '',
              settledAt: now,
              settledBy: req.user._id,
              settledByName: req.user.name || '',
            },
          },
          { session, new: true }
        ),
        session
      );
      if (!updatedAppointment) {
        throw routeError(409, 'Appointment was already settled or is no longer open for payment');
      }

      return { updatedAppointment, createdSale };
    });

    logger.info(`Service appointment settled: ${updatedAppointment.appointmentNumber || updatedAppointment._id} | ${paymentMethod} | KES ${createdSale.grandTotal}`);
    return res.status(201).json({ appointment: updatedAppointment, sale: createdSale });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Appointment has already been settled' });
    }
    return sendError(res, err);
  }
});

module.exports = router;
