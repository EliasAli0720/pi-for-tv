import { lines } from './media.js';
import { apps } from '../apps.js';
import { entry } from './search.js';

export default () => ({ photo: 'entertainment', lines: [...entry(), ...lines()], rail: apps() });
