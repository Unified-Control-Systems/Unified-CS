import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/',
  useRouter: () => router,
}));

vi.mock('@/lib/erp-client', () => ({
  loadShellSession: async () => ({}),
}));

import AccountSecurityPage from '../app/account/security/page';
import ForgotPasswordPage from '../app/forgot-password/page';
import LoginPage from '../app/login/page';
import RegisterPage from '../app/register/page';
import ResetPasswordPage from '../app/reset-password/page';
import VerifyEmailPage from '../app/verify-email/page';
import { describeDevice } from '../lib/describe-device';

type Reply = { status?: number; body?: unknown };

const PASSWORD = 'Correct-horse-9';

/** Answers fetch by "METHOD path" and records the calls. */
function mockApi(replies: Record<string, Reply | (() => Reply)>) {
  const calls: Array<{ key: string; body: unknown }> = [];

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const key = `${init.method} ${url.replace('/api/auth/', '')}`;
      calls.push({
        key,
        body: init.body ? JSON.parse(init.body as string) : undefined,
      });
      const entry = replies[key];
      if (!entry) throw new Error(`Unexpected request: ${key}`);
      const { status = 200, body = {} } =
        typeof entry === 'function' ? entry() : entry;
      return Response.json(body, { status });
    }),
  );

  return calls;
}

describe('Authentication pages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('login links to the other pages and offers a new link to unverified users', async () => {
    mockApi({
      'POST login': {
        status: 401,
        body: {
          code: 'EMAIL_NOT_VERIFIED',
          message: 'Verify your email address before signing in',
        },
      },
    });
    const user = userEvent.setup();
    render(<LoginPage />);

    expect(screen.getByRole('link', { name: /forgot/i })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(
      screen.getByRole('link', { name: 'Create an organization' }),
    ).toHaveAttribute('href', '/register');

    await user.type(screen.getByLabelText('Email address'), 'ada@it.local');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Verify your email address');
    expect(within(alert).getByRole('link')).toHaveAttribute(
      'href',
      '/verify-email',
    );
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('register suggests an organization ID and confirms the account', async () => {
    const calls = mockApi({
      'POST register': {
        status: 201,
        body: {
          organizationSlug: 'cafe-noir',
          email: 'ada@it.local',
          verificationEmailQueued: true,
        },
      },
    });
    const user = userEvent.setup();
    render(<RegisterPage />);

    await user.type(screen.getByLabelText('Organization name'), 'Café Noir!');
    expect(screen.getByLabelText('Organization ID')).toHaveValue('cafe-noir');
    await user.type(screen.getByLabelText('First name'), 'Ada');
    await user.type(screen.getByLabelText('Last name'), 'Admin');
    await user.type(screen.getByLabelText('Email address'), 'ada@it.local');
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(
      screen.getByRole('button', { name: 'Create organization' }),
    );

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('ada@it.local');
    expect(status).toHaveFocus();
    expect(calls).toEqual([
      {
        key: 'POST register',
        body: {
          organizationName: 'Café Noir!',
          organizationSlug: 'cafe-noir',
          firstName: 'Ada',
          lastName: 'Admin',
          email: 'ada@it.local',
          password: PASSWORD,
        },
      },
    ]);
  });

  it('forgot password shows a server error and allows another try', async () => {
    let attempts = 0;
    mockApi({
      'POST forgot-password': () => {
        attempts += 1;
        return attempts === 1
          ? { status: 400, body: { message: ['email must be an email'] } }
          : { status: 202, body: { message: 'A link is on its way.' } };
      },
    });
    const user = userEvent.setup();
    render(<ForgotPasswordPage />);

    await user.type(screen.getByLabelText('Organization'), 'Demo-Org');
    await user.type(screen.getByLabelText('Email address'), 'ada@it.local');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'email must be an email',
    );

    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'A link is on its way.',
    );
  });

  it('reset password takes the token from the link and clears the address bar', async () => {
    window.history.replaceState(null, '', '/reset-password#token=raw-token');
    const calls = mockApi({ 'POST reset-password': {} });
    const user = userEvent.setup();
    render(<ResetPasswordPage />);
    await waitFor(() => expect(window.location.hash).toBe(''));

    await user.type(screen.getByLabelText('New password'), PASSWORD);
    await user.type(
      screen.getByLabelText('Confirm new password'),
      'Something-else-9',
    );
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('do not match');
    expect(calls).toHaveLength(0);

    await user.clear(screen.getByLabelText('Confirm new password'));
    await user.type(screen.getByLabelText('Confirm new password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your password has been changed',
    );
    expect(calls[0].body).toEqual({ token: 'raw-token', password: PASSWORD });
  });

  it('reset password explains itself when opened without a link', async () => {
    render(<ResetPasswordPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'only works from the link',
    );
  });

  it('verify email waits for a click, then offers a new link if refused', async () => {
    window.history.replaceState(null, '', '/verify-email#token=raw-token');
    const calls = mockApi({
      'POST verify-email': {
        status: 400,
        body: { message: 'This link is invalid or has expired' },
      },
    });
    const user = userEvent.setup();
    render(<VerifyEmailPage />);

    const button = await screen.findByRole('button', {
      name: 'Verify email address',
    });
    expect(calls).toHaveLength(0);
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent('has expired');
    expect(
      screen.getByRole('button', { name: 'Send a new link' }),
    ).toBeInTheDocument();
  });
});

describe('Account security page', () => {
  const session = (id: string, current: boolean) => ({
    id,
    current,
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0',
    ipAddress: '203.0.113.7',
    signedInAt: '2026-12-20T10:00:00Z',
    lastUsedAt: '2026-12-21T10:00:00Z',
  });

  beforeEach(() => vi.clearAllMocks());

  it('lists sessions and signs one out', async () => {
    let sessions = [session('this', true), session('other', false)];
    const calls = mockApi({
      'GET sessions': () => ({ body: sessions }),
      'DELETE sessions/other': () => {
        sessions = sessions.slice(0, 1);
        return {};
      },
    });
    const user = userEvent.setup();
    render(<AccountSecurityPage />);

    expect(await screen.findAllByText('Firefox on Linux')).toHaveLength(2);
    expect(screen.getByText('This session')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /^Sign out Firefox on Linux/ }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'The session was signed out.',
    );
    expect(screen.getAllByText('Firefox on Linux')).toHaveLength(1);
    expect(
      screen.queryByRole('button', { name: 'Sign out all others' }),
    ).not.toBeInTheDocument();
    expect(calls.map(({ key }) => key)).toContain('DELETE sessions/other');
  });

  it('changes the password and reports a wrong current one', async () => {
    let correct = false;
    const calls = mockApi({
      'GET sessions': { body: [session('this', true)] },
      'POST change-password': () =>
        correct
          ? {}
          : { status: 400, body: { message: 'Current password is incorrect' } },
    });
    const user = userEvent.setup();
    render(<AccountSecurityPage />);
    await screen.findByText('Firefox on Linux');

    await user.type(screen.getByLabelText('Current password'), 'Old-pass-123');
    await user.type(screen.getByLabelText('New password'), PASSWORD);
    await user.type(screen.getByLabelText('Confirm new password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Current password is incorrect',
    );

    correct = true;
    await user.click(screen.getByRole('button', { name: 'Change password' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Password changed',
    );
    expect(screen.getByLabelText('Current password')).toHaveValue('');
    expect(calls.at(-2)).toEqual({
      key: 'POST change-password',
      body: { currentPassword: 'Old-pass-123', newPassword: PASSWORD },
    });
  });

  it('goes to sign-in when the session has ended', async () => {
    mockApi({ 'GET sessions': { status: 401 } });
    render(<AccountSecurityPage />);

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });
});

describe('describeDevice', () => {
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0',
      'Edge on Windows',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1',
      'Safari on iOS',
    ],
    ['curl/8.0', 'Unknown device'],
    [null, 'Unknown device'],
  ])('%s -> %s', (userAgent, label) => {
    expect(describeDevice(userAgent)).toBe(label);
  });
});
