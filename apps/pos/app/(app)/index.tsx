import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAuth } from '../../src/auth/AuthProvider';
import { OfflineBanner } from '../../src/components/Banner';
import { Button } from '../../src/components/Button';
import { useSync } from '../../src/sync/runtime';
import { theme } from '../../src/theme';

/** Placeholder home. M2 replaces this with the order screen. */
export default function Home() {
  const { state, signOut, verify } = useAuth();
  const router = useRouter();
  const sync = useSync();
  const [blocked, setBlocked] = useState<string | null>(null);
  if (state.status !== 'signed-in') return null;

  const waiting = sync.state.pending + sync.state.needsAttention;

  return (
    <View
      style={{
        flex: 1,
        padding: 24,
        gap: 20,
        justifyContent: 'center',
        backgroundColor: theme.colors.bg,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ fontSize: 28, fontWeight: '800', color: theme.colors.text }}
      >
        Hello, {state.user.name}
      </Text>
      <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>
        Signed in as {state.user.role === 'owner' ? 'owner' : 'worker'}.
      </Text>

      {state.verification === 'offline' ? (
        <OfflineBanner>
          No signal right now. You can keep working. Your sign-in is checked again when you are back
          online.
        </OfflineBanner>
      ) : null}
      {state.verification === 'offline' ? (
        <Button label="Check again" onPress={() => void verify()} />
      ) : null}

      <Button label="New sale" onPress={() => router.push('/(app)/shops')} />
      <Button label="Record return" onPress={() => router.push('/(app)/returns')} />

      {/*
        The count is here because an unsent sale is the one thing on this phone that can be lost,
        and a worker should not have to go looking to find out whether it happened.
      */}
      <Button
        label={waiting === 0 ? 'Sync status' : `Sync status — ${waiting} waiting to be sent`}
        onPress={() => router.push('/sync')}
      />

      {blocked ? <OfflineBanner>{blocked}</OfflineBanner> : null}
      {blocked ? (
        <Button label="Open sync status" onPress={() => router.push('/sync?blocked=1')} />
      ) : null}
      <Button label="Sign out" onPress={async () => setBlocked(await signOut())} />
    </View>
  );
}
