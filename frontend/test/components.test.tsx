import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LoadMore } from '../src/components/ui';
import { Stars, StarPicker } from '../src/components/StarRating';
import { OrderTimeline } from '../src/components/OrderTimeline';
import { OrderStatus } from '@quickbite/shared';

/**
 * LoadMore decides whether more pages exist. Getting it wrong is exactly the
 * bug it was written to fix - a list that silently stops at its first page -
 * so the boundaries are covered explicitly.
 */
describe('LoadMore', () => {
  it('offers the next page while some rows are unloaded', () => {
    render(<LoadMore loaded={12} total={29} onClick={vi.fn()} />);

    expect(screen.getByText('Showing 12 of 29')).toBeInTheDocument();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });

  it('retires the button once everything is loaded', () => {
    render(<LoadMore loaded={29} total={29} onClick={vi.fn()} />);

    expect(screen.getByText('Showing 29 of 29')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  // An empty list shows its own empty state; a bare "Showing 0 of 0" under it
  // would be noise.
  it('renders nothing at all when the list is empty', () => {
    const { container } = render(<LoadMore loaded={0} total={0} onClick={vi.fn()} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('shows no button when a single page covers the total', () => {
    render(<LoadMore loaded={5} total={5} onClick={vi.fn()} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  // Defensive: a stale total shorter than what is already loaded must not
  // resurrect the button.
  it('shows no button when loaded exceeds total', () => {
    render(<LoadMore loaded={30} total={29} onClick={vi.fn()} />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('calls onClick when pressed', async () => {
    const onClick = vi.fn();
    render(<LoadMore loaded={12} total={29} onClick={onClick} />);

    await userEvent.click(screen.getByRole('button'));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('uses a custom label', () => {
    render(<LoadMore loaded={10} total={13} onClick={vi.fn()} label="Load older orders" />);

    expect(screen.getByRole('button', { name: /Load older orders/ })).toBeInTheDocument();
  });

  // Without this, an impatient double click fires two requests for the same page.
  it('disables the button while the next page is loading', () => {
    render(<LoadMore loaded={12} total={29} loading onClick={vi.fn()} />);

    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('Stars', () => {
  it('fills the rounded number of stars', () => {
    const { container } = render(<Stars value={3.4} />);

    const filled = container.querySelectorAll('.fill-amber-400');
    expect(filled).toHaveLength(3);
  });

  it('rounds half a star up', () => {
    const { container } = render(<Stars value={3.5} />);

    expect(container.querySelectorAll('.fill-amber-400')).toHaveLength(4);
  });

  it('renders five stars regardless of the value', () => {
    const { container } = render(<Stars value={2} />);

    expect(container.querySelectorAll('svg')).toHaveLength(5);
  });

  it('shows none filled for an unrated restaurant', () => {
    const { container } = render(<Stars value={0} />);

    expect(container.querySelectorAll('.fill-amber-400')).toHaveLength(0);
  });

  it('exposes the value to screen readers', () => {
    render(<Stars value={4} />);

    expect(screen.getByLabelText('4 out of 5')).toBeInTheDocument();
  });
});

describe('StarPicker', () => {
  it('reports the rating that was clicked', async () => {
    const onChange = vi.fn();
    render(<StarPicker value={0} onChange={onChange} />);

    await userEvent.click(screen.getByRole('button', { name: '4 stars' }));

    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('labels a single star in the singular', () => {
    render(<StarPicker value={0} onChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: '1 star' })).toBeInTheDocument();
  });

  it('reflects the current selection', () => {
    const { container } = render(<StarPicker value={3} onChange={vi.fn()} />);

    expect(container.querySelectorAll('.fill-amber-400')).toHaveLength(3);
  });

  // The picker is disabled while the review is in flight so a second click
  // cannot submit a different rating than the one being saved.
  it('ignores clicks while disabled', async () => {
    const onChange = vi.fn();
    render(<StarPicker value={0} onChange={onChange} disabled />);

    await userEvent.click(screen.getByRole('button', { name: '5 stars' }));

    expect(onChange).not.toHaveBeenCalled();
  });

  it('previews the rating under the cursor', async () => {
    const { container } = render(<StarPicker value={1} onChange={vi.fn()} />);

    await userEvent.hover(screen.getByRole('button', { name: '4 stars' }));

    expect(container.querySelectorAll('.fill-amber-400')).toHaveLength(4);
  });
});

describe('OrderTimeline', () => {
  it('shows every stage of the happy path', () => {
    render(<OrderTimeline status={OrderStatus.PREPARING} />);

    for (const label of [/placed/i, /confirmed/i, /preparing/i, /ready/i, /on the way/i, /delivered/i]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  // A cancelled order never reaches the later stages, so showing the normal
  // six-step progression would misrepresent what happened.
  it('renders a distinct state for a cancelled order', () => {
    render(<OrderTimeline status={OrderStatus.CANCELLED} />);

    expect(screen.getByText(/cancelled/i)).toBeInTheDocument();
    expect(screen.queryByText(/on the way/i)).not.toBeInTheDocument();
  });

  it('renders for every non-terminal status without crashing', () => {
    for (const status of [
      OrderStatus.PENDING,
      OrderStatus.CONFIRMED,
      OrderStatus.PREPARING,
      OrderStatus.READY,
      OrderStatus.PICKED_UP,
      OrderStatus.DELIVERED,
    ]) {
      const { unmount } = render(<OrderTimeline status={status} />);
      expect(screen.getByText(/placed/i)).toBeInTheDocument();
      unmount();
    }
  });
});
