import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import {
  formatCapturedTimestamp,
  PhotoCaptureController,
  type CapturedPhotoEvidence,
  type PhotoCaptureAdapter,
} from '../returns/photo-controller';
import { theme } from '../theme';
import { Button } from './Button';

export interface PhotoCaptureProps {
  /** Camera + compression adapter; compresses first and returns raw bytes for SHA-256 hashing. */
  adapter: PhotoCaptureAdapter;
  value?: CapturedPhotoEvidence | null;
  onChange: (photo: CapturedPhotoEvidence | null) => void;
  label?: string;
  helperText?: string;
  /** Allows clearing an optional photo. Leave false when evidence is mandatory. */
  allowRemove?: boolean;
  disabledReason?: string | null;
}

/**
 * C14 — Photo Capture for the offline POS.
 *
 * Captures return or signed-slip photo evidence with 64 px touch targets, displays the device
 * capture timestamp alongside a short SHA-256 integrity badge, and lets the worker retake it.
 */
export function PhotoCapture({
  adapter,
  value = null,
  onChange,
  label = 'Evidence photo',
  helperText = 'Show the batch code, expiry date, or damage clearly in the frame.',
  allowRemove = false,
  disabledReason = null,
}: PhotoCaptureProps) {
  const controller = useMemo(
    () => new PhotoCaptureController({ adapter, initialPhoto: value }),
    [adapter],
  );
  const [state, setState] = useState(controller.getState);

  useEffect(() => controller.subscribe(() => setState(controller.getState())), [controller]);
  useEffect(() => {
    controller.syncExternalValue(value);
  }, [controller, value]);

  const busy = state.status === 'capturing';
  const photo =
    state.status === 'ready' ? state.photo : state.status === 'capturing' ? state.previous : value;
  const error = state.status === 'capturing' ? null : state.error;

  async function handleCapture() {
    const next = await controller.capture();
    if (next) onChange(next);
  }

  function handleRemove() {
    controller.clear();
    onChange(null);
  }

  return (
    <View
      style={{
        borderWidth: 2,
        borderColor: error ? theme.colors.error : theme.colors.border,
        borderRadius: 12,
        padding: 16,
        backgroundColor: '#FFFFFF',
        gap: 12,
      }}
    >
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.text }}>{label}</Text>
        <Text style={{ fontSize: theme.minText, color: theme.colors.muted }}>{helperText}</Text>
      </View>

      {photo ? (
        <View style={{ gap: 10 }}>
          <Image
            source={{ uri: photo.uri }}
            accessibilityLabel={`${label} preview`}
            style={{
              width: '100%',
              height: 220,
              borderRadius: 10,
              backgroundColor: theme.colors.bg,
            }}
            resizeMode="cover"
          />
          <View
            style={{
              backgroundColor: theme.colors.bg,
              borderRadius: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              gap: 4,
            }}
          >
            <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
              Captured: {formatCapturedTimestamp(photo.capturedAt)}
            </Text>
            <Text style={{ fontSize: 15, color: theme.colors.muted }}>
              Integrity SHA-256: {photo.sha256.slice(0, 12)}…{photo.sha256.slice(-8)}
            </Text>
          </View>
        </View>
      ) : null}

      {error ? (
        <Text
          accessibilityRole="alert"
          style={{ fontSize: theme.minText, color: theme.colors.error, fontWeight: '600' }}
        >
          {error}
        </Text>
      ) : null}

      <View style={{ gap: 10 }}>
        <Button
          label={photo ? 'Retake photo' : 'Take evidence photo'}
          onPress={() => void handleCapture()}
          busy={busy}
          disabledReason={disabledReason}
        />

        {photo && allowRemove && !busy && !disabledReason ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove photo"
            onPress={handleRemove}
            style={{
              minHeight: theme.minTarget,
              borderRadius: 12,
              borderWidth: 2,
              borderColor: theme.colors.border,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 20,
              backgroundColor: '#FFFFFF',
            }}
          >
            <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
              Remove photo
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
