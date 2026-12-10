import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FranjaPrueba } from './FranjaPrueba';

describe('FranjaPrueba', () => {
  it('avisa que es el entorno de prueba solo en el build de prueba', () => {
    const { rerender, container } = render(<FranjaPrueba entorno="prueba" />);
    expect(screen.getByRole('note', { name: /entorno de prueba/i })).toBeInTheDocument();
    rerender(<FranjaPrueba entorno="" />);
    expect(container).toBeEmptyDOMElement();
  });
});
