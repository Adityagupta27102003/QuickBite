import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';

vi.mock('../src/api/orders', () => ({ getOrderDriver: vi.fn() }));
vi.mock('../src/api/auth', () => ({ resetPassword: vi.fn(), forgotPassword: vi.fn() }));

const { getOrderDriver } = await import('../src/api/orders');
const { resetPassword } = await import('../src/api/auth');
const { DriverContactCard, telHref } = await import('../src/components/DriverContactCard');
const { ResetPasswordPage, readResetToken } = await import('../src/pages/ResetPasswordPage');

function renderWithProviders(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('DriverContactCard', () => {
  it("shows the driver's name and number with a call link", async () => {
    vi.mocked(getOrderDriver).mockResolvedValue({ name: 'Ravi Kumar', phone: '+91 98765 43210' });

    renderWithProviders(<DriverContactCard orderId="order-1" />);

    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText('+91 98765 43210')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /call/i })).toHaveAttribute('href', 'tel:+919876543210');
  });

  it('says so, and offers no call button, when the driver has no number', async () => {
    vi.mocked(getOrderDriver).mockResolvedValue({ name: 'Ravi Kumar', phone: null });

    renderWithProviders(<DriverContactCard orderId="order-1" />);

    expect(await screen.findByText('No phone number on file')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /call/i })).not.toBeInTheDocument();
  });

  it('renders nothing if the details cannot be loaded', async () => {
    vi.mocked(getOrderDriver).mockRejectedValue(new Error('409'));

    const { container } = renderWithProviders(<DriverContactCard orderId="order-1" />);

    await vi.waitFor(() => expect(getOrderDriver).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});

describe('telHref', () => {
  it('keeps only digits and a leading plus', () => {
    expect(telHref('+91 (98765) 43-210')).toBe('tel:+919876543210');
    expect(telHref('98765 43210')).toBe('tel:9876543210');
  });
});

describe('readResetToken', () => {
  it('reads the token from the fragment', () => {
    expect(readResetToken('#token=abc_DEF-123')).toBe('abc_DEF-123');
  });

  it('returns null when there is none', () => {
    expect(readResetToken('')).toBeNull();
    expect(readResetToken('#other=1')).toBeNull();
  });
});

describe('ResetPasswordPage', () => {
  const TOKEN = 'x'.repeat(43);

  it('explains, instead of showing a form, when the link has no token', () => {
    window.history.replaceState(null, '', '/reset-password');

    renderWithProviders(<ResetPasswordPage />);

    expect(screen.getByText(/reset link is incomplete/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/new password/i)).not.toBeInTheDocument();
  });

  it('removes the token from the address bar once it has read it', () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);

    renderWithProviders(<ResetPasswordPage />);

    expect(window.location.hash).toBe('');
  });

  it('will not submit two passwords that differ', async () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    const user = userEvent.setup();
    renderWithProviders(<ResetPasswordPage />);

    await user.type(screen.getByLabelText(/^New password/), 'password-one');
    await user.type(screen.getByLabelText('Confirm new password'), 'password-two');

    expect(screen.getByText('The two passwords do not match.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /change password/i })).toBeDisabled();
    expect(resetPassword).not.toHaveBeenCalled();
  });

  it('sends the token from the link with the new password', async () => {
    window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
    vi.mocked(resetPassword).mockResolvedValue(null);
    const user = userEvent.setup();
    renderWithProviders(<ResetPasswordPage />);

    await user.type(screen.getByLabelText(/^New password/), 'brand-new-pass');
    await user.type(screen.getByLabelText('Confirm new password'), 'brand-new-pass');
    await user.click(screen.getByRole('button', { name: /change password/i }));

    expect(resetPassword).toHaveBeenCalledWith(TOKEN, 'brand-new-pass');
  });
});
