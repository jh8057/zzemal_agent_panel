import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { PanelIcon } from './PanelIcon';

it('draws a named icon, and shows anything else as text', () => {
  const { container, rerender } = render(<PanelIcon icon="moon" />);
  expect(container.querySelector('svg path')).toHaveAttribute('d');
  for (const icon of ['calendar', 'gem']) {
    rerender(<PanelIcon icon={icon} />);
    expect(container.querySelector('svg path')).toHaveAttribute('d');
  }
  rerender(<PanelIcon icon="🌙" />);
  expect(container).toHaveTextContent('🌙');
  rerender(<PanelIcon icon="constructor" />);
  expect(container).toHaveTextContent('constructor');
});
