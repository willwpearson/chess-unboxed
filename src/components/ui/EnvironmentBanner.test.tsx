import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EnvironmentBanner } from './EnvironmentBanner';

describe('EnvironmentBanner', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('labels staging', () => {
    render(<EnvironmentBanner env="staging" />);
    expect(screen.getByRole('status')).toHaveTextContent('Staging · Test data only');
  });

  it('labels other preview deployments', () => {
    render(<EnvironmentBanner env="preview" />);
    expect(screen.getByRole('status')).toHaveTextContent('Preview deployment');
  });

  it.each(['production', 'development'] as const)('renders nothing in %s', (env) => {
    const { container } = render(<EnvironmentBanner env={env} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('defaults to the current app env', () => {
    vi.stubEnv('NEXT_PUBLIC_APP_ENV', 'staging');
    render(<EnvironmentBanner />);
    expect(screen.getByRole('status')).toHaveAttribute('data-app-env', 'staging');
  });
});
