import { Slot } from 'expo-router';
import { deviceReturnsRuntime } from '../../src/returns/device-runtime';
import { PosReturnsProvider } from '../../src/returns/runtime';

// Everything behind the sign-in wall lives in this folder. M2-M6 screens go here.
export default function AppLayout() {
  return (
    <PosReturnsProvider runtime={deviceReturnsRuntime}>
      <Slot />
    </PosReturnsProvider>
  );
}
