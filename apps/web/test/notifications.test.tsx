import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mockErpFetch = vi.fn();
vi.mock('@/lib/erp-client', () => ({
  erpFetch: (...args: unknown[]) => mockErpFetch(...args),
}));

import { NotificationBell } from '../components/layout/notification-bell';

const notice = (id: string, overrides = {}) => ({
  id,
  title: `Title ${id}`,
  message: `Message ${id}`,
  link: null,
  isRead: false,
  createdAt: new Date().toISOString(),
  ...overrides,
});
const link = '/sales?tab=invoices&search=INV-1';

let notifications: ReturnType<typeof notice>[];
const answer = async (path: string, options?: RequestInit) => {
  if (options?.method === 'PATCH') {
    notifications = notifications.map((item) =>
      path === 'notifications/read-all' ||
      path === `notifications/${item.id}/read`
        ? { ...item, isRead: true }
        : item,
    );
    return {};
  }
  const unreadCount = notifications.filter(({ isRead }) => !isRead).length;
  return { notifications, unreadCount };
};

beforeEach(() => {
  notifications = [notice('1', { link }), notice('2'), notice('3')];
  mockErpFetch.mockReset().mockImplementation(answer);
});
afterEach(() => vi.useRealTimers());

const open = async () => {
  const user = userEvent.setup();
  render(<NotificationBell />);
  await user.click(
    await screen.findByRole('button', { name: '3 unread notifications' }),
  );
  return user;
};

it('links notices to their records and marks them as read', async () => {
  const user = await open();
  const record = screen.getByRole('link', { name: /Title 1/ });
  expect(record).toHaveAttribute('href', link);
  expect(screen.queryByRole('link', { name: /Title 2/ })).toBeNull();

  await user.click(
    screen.getByRole('button', { name: 'Mark Title 2 as read' }),
  );
  expect(await screen.findByText('2 unread')).toBeInTheDocument();

  record.addEventListener('click', (event) => event.preventDefault());
  await user.click(record);
  expect(mockErpFetch).toHaveBeenCalledWith('notifications/1/read', {
    method: 'PATCH',
  });
  expect(screen.queryByText('Message 1')).not.toBeInTheDocument();
});

it('marks all as read at once', async () => {
  const user = await open();
  await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
  expect(await screen.findByText('0 unread')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /as read/ })).toBeNull();
});

it('keeps the list when an update fails', async () => {
  const user = await open();
  mockErpFetch.mockImplementation((path: string, options?: RequestInit) =>
    options?.method ? Promise.reject(new Error('Offline')) : answer(path),
  );
  await user.click(screen.getByRole('button', { name: 'Mark all as read' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Offline');
  expect(screen.getByText('Message 1')).toBeInTheDocument();
});

it('looks for new notices every minute', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  render(<NotificationBell />);
  await screen.findByRole('button', { name: '3 unread notifications' });
  notifications = [...notifications, notice('4')];
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: '4 unread notifications' }),
    ).toBeInTheDocument(),
  );
});

it('reloads the page only if the link was open before', async () => {
  const reload = vi.fn();
  const place = { pathname: '/crm', search: '', reload };
  vi.stubGlobal('location', place);
  try {
    const user = await open();
    const record = screen.getByRole('link', { name: /Title 1/ });
    record.addEventListener('click', (event) => event.preventDefault());
    mockErpFetch.mockImplementation((path: string, options?: RequestInit) => {
      // The router is there before the notice is marked as read.
      [place.pathname, place.search] = ['/sales', link.slice('/sales'.length)];
      return answer(path, options);
    });
    await user.click(record);
    await screen.findByRole('button', { name: '2 unread notifications' });
    expect(reload).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /unread/ }));
    await user.click(screen.getByRole('link', { name: /Title 1/ }));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  } finally {
    vi.unstubAllGlobals();
  }
});
