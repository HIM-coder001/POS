import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import Login from '../pages/Login';
import Register from '../pages/Register';
import api from '../services/api';

const authMock = vi.hoisted(() => ({
  login: vi.fn(),
  completeLogin: vi.fn(),
  verifyOtp: vi.fn(),
  resendOtp: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => authMock,
}));

vi.mock('../services/api', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}));

function renderAuthPages(initialPath) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/dashboard" element={<div data-testid="dashboard">dashboard</div>} />
        <Route path="/checkout" element={<div data-testid="checkout">checkout</div>} />
        <Route path="/onboarding" element={<div data-testid="onboarding">onboarding</div>} />
        <Route path="/plans" element={<div data-testid="plans">plans</div>} />
      </Routes>
    </MemoryRouter>
  );
}

function chooseRole(role) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`Continue as ${role}`) }));
}

function submitCredentials(email = 'admin@duka.co.ke', password = 'secret123') {
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

function fillRegister({ business = 'Mama Pima Store', name = 'Grace Wanjiru', email = 'grace@duka.co.ke', password, confirm }) {
  fireEvent.change(screen.getByLabelText('Business name'), { target: { value: business } });
  fireEvent.change(screen.getByLabelText('Your full name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: confirm } });
}

describe('Login page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.scrollTo = vi.fn();
    authMock.resendOtp.mockResolvedValue({});
  });

  it('shows the role chooser first', () => {
    renderAuthPages('/login');
    expect(screen.getByRole('heading', { name: 'Sign in to your workspace' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue as Admin/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Continue as Staff/ })).toBeTruthy();
  });

  it('rejects a cashier account on the admin sign-in path', async () => {
    authMock.login.mockResolvedValue({ role: 'cashier', setupComplete: true });
    renderAuthPages('/login');

    chooseRole('Admin');
    expect(screen.getByRole('heading', { name: 'Admin sign in' })).toBeTruthy();
    submitCredentials();

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('This account does not have Admin/Manager access.');
    });
    expect(authMock.completeLogin).not.toHaveBeenCalled();
    expect(screen.queryByTestId('dashboard')).toBeNull();
  });

  it('rejects an admin account on the staff sign-in path', async () => {
    authMock.login.mockResolvedValue({ role: 'admin', setupComplete: true });
    renderAuthPages('/login');

    chooseRole('Staff');
    expect(screen.getByRole('heading', { level: 2, name: 'Staff sign in' })).toBeTruthy();
    submitCredentials();

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Please use the Admin/Manager login for this account.');
    });
    expect(authMock.completeLogin).not.toHaveBeenCalled();
  });

  it('signs an admin in and routes to the dashboard', async () => {
    const user = { _id: 'u1', role: 'admin', setupComplete: true };
    authMock.login.mockResolvedValue(user);
    renderAuthPages('/login');

    chooseRole('Admin');
    submitCredentials('admin@duka.co.ke', 'admin1234');

    await waitFor(() => {
      expect(screen.getByTestId('dashboard')).toBeTruthy();
    });
    expect(authMock.login).toHaveBeenCalledWith('admin@duka.co.ke', 'admin1234');
    expect(authMock.completeLogin).toHaveBeenCalledWith(user);
  });

  it('routes a cashier to checkout and an incomplete signup to onboarding', async () => {
    authMock.login.mockResolvedValue({ role: 'cashier', setupComplete: true });
    const first = renderAuthPages('/login');
    chooseRole('Staff');
    submitCredentials('cashier@duka.co.ke', 'cashier1234');
    await waitFor(() => expect(screen.getByTestId('checkout')).toBeTruthy());
    first.unmount();

    authMock.login.mockResolvedValue({ role: 'admin', setupComplete: false });
    renderAuthPages('/login');
    chooseRole('Admin');
    submitCredentials();
    await waitFor(() => expect(screen.getByTestId('onboarding')).toBeTruthy());
  });

  it('sends users who picked a plan to the plans page after sign-in', async () => {
    authMock.login.mockResolvedValue({ role: 'admin', setupComplete: true });
    renderAuthPages('/login?intent=plan&plan=growth');

    chooseRole('Admin');
    submitCredentials();

    await waitFor(() => expect(screen.getByTestId('plans')).toBeTruthy());
  });

  it('verifies the OTP code and completes sign-in', async () => {
    const user = { _id: 'u1', role: 'admin', setupComplete: true };
    authMock.login.mockResolvedValue({ otpSent: true, role: 'admin', email: 'admin@duka.co.ke', devOtp: '123456' });
    authMock.verifyOtp.mockResolvedValue(user);
    renderAuthPages('/login');

    chooseRole('Admin');
    submitCredentials();

    await screen.findByRole('heading', { name: 'Check your email' });
    expect(screen.getByText('Dev: 123456')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Resend in \d+s/ }).disabled).toBe(true);

    const digits = '123456';
    for (let index = 0; index < digits.length; index += 1) {
      fireEvent.change(screen.getByLabelText(`Digit ${index + 1}`), { target: { value: digits[index] } });
    }

    await waitFor(() => {
      expect(authMock.verifyOtp).toHaveBeenCalledWith('admin@duka.co.ke', '123456', false);
      expect(screen.getByTestId('dashboard')).toBeTruthy();
    });
    expect(authMock.completeLogin).toHaveBeenCalledWith(user);
  });

  it('shows an error and clears the code when OTP verification fails', async () => {
    authMock.login.mockResolvedValue({ otpSent: true, role: 'admin', email: 'admin@duka.co.ke' });
    authMock.verifyOtp.mockRejectedValue({ response: { data: { message: 'Incorrect code' } } });
    renderAuthPages('/login');

    chooseRole('Admin');
    submitCredentials();
    await screen.findByRole('heading', { name: 'Check your email' });

    const digits = '123456';
    for (let index = 0; index < digits.length; index += 1) {
      fireEvent.change(screen.getByLabelText(`Digit ${index + 1}`), { target: { value: digits[index] } });
    }

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Incorrect code');
    });
    expect(screen.getByLabelText('Digit 1').value).toBe('');
  });

  it('requests a password reset link and confirms the email was sent', async () => {
    api.post.mockResolvedValue({ data: { message: 'If that email exists, a reset link has been sent.' } });
    renderAuthPages('/login');

    chooseRole('Staff');
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    expect(screen.getByRole('heading', { name: 'Reset password' })).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'staff@duka.co.ke' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'staff@duka.co.ke' });
      expect(screen.getByText('Email sent')).toBeTruthy();
    });
    expect(screen.getByText('If that email exists, a reset link has been sent.')).toBeTruthy();
  });
});

describe('Register page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('validates password length and confirmation before signing up', () => {
    renderAuthPages('/register');

    fillRegister({ password: 'short', confirm: 'short' });
    fireEvent.click(screen.getByRole('button', { name: /Create workspace/ }));
    expect(screen.getByRole('alert').textContent).toContain('Password must be at least 8 characters.');

    fillRegister({ password: 'password123', confirm: 'password456' });
    fireEvent.click(screen.getByRole('button', { name: /Create workspace/ }));
    expect(screen.getByRole('alert').textContent).toContain('Passwords do not match.');
    expect(api.post).not.toHaveBeenCalled();
  });

  it('creates the unverified workspace, verifies the email, then continues to onboarding', async () => {
    const verified = { _id: 'u2', name: 'Grace Wanjiru', email: 'grace@duka.co.ke', role: 'admin', setupComplete: false, token: 'jwt' };
    api.post.mockImplementation((url) => {
      if (url === '/auth/signup') {
        return Promise.resolve({
          data: {
            verificationRequired: true,
            email: 'grace@duka.co.ke',
            name: 'Grace Wanjiru',
            devOtp: '123456',
          },
        });
      }
      if (url === '/auth/verify-signup') return Promise.resolve({ data: verified });
      return Promise.reject(new Error(`Unexpected POST ${url}`));
    });
    renderAuthPages('/register');

    fillRegister({ password: 'password123', confirm: 'password123' });
    fireEvent.click(screen.getByRole('button', { name: /Create workspace/ }));

    await screen.findByRole('heading', { name: 'Verify your email' });
    expect(api.post).toHaveBeenCalledWith('/auth/signup', {
      name: 'Grace Wanjiru',
      email: 'grace@duka.co.ke',
      password: 'password123',
      businessName: 'Mama Pima Store',
      plan: 'starter',
      billingCycle: 'monthly',
    });
    expect(authMock.completeLogin).not.toHaveBeenCalled();
    expect(screen.getByText('Dev: 123456')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Resend in \d+s/ }).disabled).toBe(true);

    const digits = '123456';
    for (let index = 0; index < digits.length; index += 1) {
      fireEvent.change(screen.getByLabelText(`Digit ${index + 1}`), { target: { value: digits[index] } });
    }

    await waitFor(() => {
      expect(api.post).toHaveBeenCalledWith('/auth/verify-signup', {
        email: 'grace@duka.co.ke',
        otp: '123456',
      });
      expect(screen.getByTestId('onboarding')).toBeTruthy();
    });
    expect(authMock.completeLogin).toHaveBeenCalledWith(verified);
  });

  it('shows trial end details and submits the plan chosen during signup', async () => {
    api.post.mockResolvedValue({
      data: {
        verificationRequired: true,
        email: 'grace@duka.co.ke',
        name: 'Grace Wanjiru',
        plan: 'professional',
        billingCycle: 'yearly',
      },
    });
    renderAuthPages('/register?plan=professional&billing=yearly');

    expect(screen.getByTestId('signup-plan-notice').textContent).toContain('Your 7-day free trial ends');
    expect(screen.getByTestId('signup-plan-notice').textContent).toContain('Professional continues at');
    expect(screen.getByTestId('signup-plan-notice').textContent).toContain('KES 35,000/year');
    expect(screen.getByRole('radio', { name: 'Professional plan' }).getAttribute('aria-checked')).toBe('true');

    fillRegister({ password: 'password123', confirm: 'password123' });
    fireEvent.click(screen.getByRole('button', { name: /Create workspace/ }));

    await screen.findByRole('heading', { name: 'Verify your email' });
    expect(api.post).toHaveBeenCalledWith('/auth/signup', {
      name: 'Grace Wanjiru',
      email: 'grace@duka.co.ke',
      password: 'password123',
      businessName: 'Mama Pima Store',
      plan: 'professional',
      billingCycle: 'yearly',
    });
  });

  it('shows an error and clears the code when signup verification fails', async () => {
    api.post.mockImplementation((url) => {
      if (url === '/auth/signup') {
        return Promise.resolve({
          data: { verificationRequired: true, email: 'grace@duka.co.ke', name: 'Grace Wanjiru' },
        });
      }
      if (url === '/auth/verify-signup') {
        return Promise.reject({ response: { data: { message: 'Incorrect code. Please try again.' } } });
      }
      return Promise.reject(new Error(`Unexpected POST ${url}`));
    });
    renderAuthPages('/register');

    fillRegister({ password: 'password123', confirm: 'password123' });
    fireEvent.click(screen.getByRole('button', { name: /Create workspace/ }));
    await screen.findByRole('heading', { name: 'Verify your email' });

    const digits = '123456';
    for (let index = 0; index < digits.length; index += 1) {
      fireEvent.change(screen.getByLabelText(`Digit ${index + 1}`), { target: { value: digits[index] } });
    }

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('Incorrect code. Please try again.');
    });
    expect(screen.getByLabelText('Digit 1').value).toBe('');
    expect(authMock.completeLogin).not.toHaveBeenCalled();
  });
});
