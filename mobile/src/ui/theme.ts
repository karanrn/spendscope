import { useColorScheme } from 'react-native';

const light = {
  bg: '#f6f7f9', card: '#ffffff', text: '#16181d', muted: '#5f6673', border: '#e3e6eb',
  accent: '#1a73e8', accentText: '#ffffff', danger: '#c5221f', warn: '#b06000', ok: '#137333', bar: '#d6e4fb',
};
const dark: typeof light = {
  bg: '#101216', card: '#1a1d23', text: '#eef0f3', muted: '#9aa2ae', border: '#2b2f37',
  accent: '#8ab4f8', accentText: '#0b1a33', danger: '#f28b82', warn: '#fdd663', ok: '#81c995', bar: '#26385a',
};
export type Theme = typeof light;

export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
