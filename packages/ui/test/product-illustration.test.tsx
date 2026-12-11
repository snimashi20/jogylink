import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ProductIllustration, sweetKind } from '../src';
import { paletteIndex } from '../src/product-illustration';

describe('ProductIllustration (C18 placeholder)', () => {
  it.each([
    ['Kalu Dodol 250g', 'dodol'],
    ['Aluwa (12 pieces)', 'aluwa'],
    ['Konda Kavum', 'kavum'],
    ['Athirasa pack', 'athirasa'],
    ['Bibikkan slice', 'bibikkan'],
    ['Milk Toffee', 'toffee'],
    ['Gift box', 'mixed'],
  ])('draws %s as %s', (name, kind) => {
    expect(sweetKind(name)).toBe(kind);
  });

  it('picks the same colour for the same name every time', () => {
    expect(paletteIndex('Kalu Dodol')).toBe(paletteIndex('kalu dodol '));
    const indexes = new Set(
      ['Kalu Dodol', 'Aluwa', 'Kavum', 'Toffee', 'Athirasa'].map(paletteIndex),
    );
    expect(indexes.size).toBeGreaterThan(1); // neighbouring cards differ
  });

  it('is a labelled image for screen readers', () => {
    render(<ProductIllustration name="Kavum" />);
    expect(screen.getByRole('img', { name: 'Illustration of Kavum' })).toBeInTheDocument();
  });

  it('uses only brand and neutral colours, never status colours', () => {
    const { container } = render(<ProductIllustration name="Kavum" />);
    expect(container.innerHTML).not.toMatch(/(fill|stroke)-(safe|watch|act|alarm|info)\b/);
  });
});
