import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RatingDelta } from './RatingDelta';

describe('RatingDelta', () => {
  it('shows a gain with a plus sign and success styling', () => {
    render(<RatingDelta delta={14} />);
    expect(screen.getByText('+14').className).toContain('text-status-success');
  });

  it('shows a loss with danger styling', () => {
    render(<RatingDelta delta={-9} />);
    expect(screen.getByText('-9').className).toContain('text-status-danger');
  });

  it('renders nothing for zero by default', () => {
    const { container } = render(<RatingDelta delta={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a neutral ±0 for zero when showZero is set', () => {
    render(<RatingDelta delta={0} showZero />);
    expect(screen.getByText('±0')).toBeInTheDocument();
  });

  it('passes className through', () => {
    render(<RatingDelta delta={3} className="ml-1" />);
    expect(screen.getByText('+3').className).toContain('ml-1');
  });
});
