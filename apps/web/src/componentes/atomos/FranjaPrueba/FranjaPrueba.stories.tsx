import type { Meta, StoryObj } from '@storybook/react-vite';
import { FranjaPrueba } from './FranjaPrueba';

const meta = { title: 'Átomos/FranjaPrueba', component: FranjaPrueba, args: { entorno: 'prueba' } } satisfies Meta<typeof FranjaPrueba>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EnPrueba: Story = {};
export const EnProduccion: Story = { args: { entorno: '' } };
