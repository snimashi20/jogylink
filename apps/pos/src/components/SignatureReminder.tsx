import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { SignatureController, type SignatureOutcome } from '../returns/signature-controller';
import { theme } from '../theme';
import { Button } from './Button';

export interface SignatureReminderProps {
  shopName: string;
  /** Receipt number or return reference printed on the paper slip. */
  referenceLabel?: string;
  /** Summary line shown on the reminder, e.g. "Agreed balance: Rs 2,400.00". */
  agreedSummary?: string;
  /** Optional initial signer name (defaults to empty so the worker must enter who signed). */
  defaultSignerName?: string;
  /** Increment or change after saving a transaction so the signer name and refusal toggle reset. */
  resetKey?: string | number;
  /** Optional slot for embedding `<PhotoCapture />` when photographing the signed slip. */
  evidenceSlot?: ReactNode;
  busy?: boolean;
  disabledReason?: string | null;
  /** Return `true` when the parent transaction saved so the form resets for the next item. */
  onConfirm: (outcome: SignatureOutcome) => boolean | void | Promise<boolean | void>;
}

/**
 * C15 — Signature Reminder for the POS.
 *
 * Prompts the worker to hand over the printed receipt/return slip, obtain the shopkeeper's pen
 * signature, and record either the signer's name or a refusal reason (Risk R3 mitigation).
 */
export function SignatureReminder({
  shopName,
  referenceLabel,
  agreedSummary,
  defaultSignerName = '',
  resetKey,
  evidenceSlot,
  busy = false,
  disabledReason = null,
  onConfirm,
}: SignatureReminderProps) {
  const controller = useMemo(() => new SignatureController(defaultSignerName), [defaultSignerName]);
  const [state, setState] = useState(controller.getState);

  useEffect(() => controller.subscribe(() => setState(controller.getState())), [controller]);
  useEffect(() => {
    if (resetKey !== undefined) {
      controller.reset(defaultSignerName);
    }
  }, [controller, defaultSignerName, resetKey]);

  async function handleSubmit() {
    const result = controller.validate();
    if (!result.ok) return;
    const saved = await onConfirm(result.outcome);
    if (saved === true) {
      controller.reset(defaultSignerName);
    }
  }

  const toggleDisabled = busy || Boolean(disabledReason);

  return (
    <View
      style={{
        borderWidth: 2,
        borderColor: theme.colors.border,
        borderRadius: 12,
        padding: 16,
        backgroundColor: '#FFFFFF',
        gap: 14,
      }}
    >
      <View
        accessibilityRole="alert"
        style={{
          backgroundColor: theme.colors.amberBg,
          borderRadius: 10,
          padding: 14,
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 20, fontWeight: '700', color: theme.colors.amberText }}>
          Ask the shop to sign the printed slip by pen
        </Text>
        <Text style={{ fontSize: theme.minText, color: theme.colors.amberText }}>
          {shopName}
          {referenceLabel ? ` · ${referenceLabel}` : ''}
        </Text>
        {agreedSummary ? (
          <Text
            style={{ fontSize: theme.minText, fontWeight: '700', color: theme.colors.amberText }}
          >
            {agreedSummary}
          </Text>
        ) : null}
      </View>

      {!state.refusedToSign ? (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
            Signed by (name — required)
          </Text>
          <TextInput
            accessibilityLabel="Signed by name"
            editable={!toggleDisabled}
            value={state.signerName}
            onChangeText={(text) => controller.setSignerName(text)}
            placeholder="Name of shop owner or staff"
            placeholderTextColor={theme.colors.muted}
            style={{
              minHeight: theme.minTarget,
              borderWidth: 2,
              borderColor: state.error ? theme.colors.error : theme.colors.border,
              borderRadius: 12,
              paddingHorizontal: 14,
              fontSize: theme.minText,
              color: theme.colors.text,
              backgroundColor: toggleDisabled ? theme.colors.disabled : '#FFFFFF',
            }}
          />
          {evidenceSlot}
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
            Reason the shop refused to sign (required)
          </Text>
          <TextInput
            accessibilityLabel="Refusal reason"
            editable={!toggleDisabled}
            value={state.refusalReason}
            onChangeText={(text) => controller.setRefusalReason(text)}
            placeholder="e.g. Owner not present at shop"
            placeholderTextColor={theme.colors.muted}
            multiline
            style={{
              minHeight: theme.minTarget + 24,
              borderWidth: 2,
              borderColor: state.error ? theme.colors.error : theme.colors.border,
              borderRadius: 12,
              paddingHorizontal: 14,
              paddingVertical: 12,
              fontSize: theme.minText,
              color: theme.colors.text,
              backgroundColor: toggleDisabled ? theme.colors.disabled : '#FFFFFF',
              textAlignVertical: 'top',
            }}
          />
        </View>
      )}

      {state.error ? (
        <Text
          accessibilityRole="alert"
          style={{ fontSize: theme.minText, color: theme.colors.error, fontWeight: '600' }}
        >
          {state.error}
        </Text>
      ) : null}

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: toggleDisabled, selected: state.refusedToSign }}
        disabled={toggleDisabled}
        onPress={() => controller.setRefusedToSign(!state.refusedToSign)}
        style={{
          minHeight: theme.minTarget,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: theme.colors.border,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 16,
          backgroundColor: theme.colors.bg,
          opacity: toggleDisabled ? 0.6 : 1,
        }}
      >
        <Text style={{ fontSize: theme.minText, fontWeight: '600', color: theme.colors.text }}>
          {state.refusedToSign ? 'Shop can sign now instead' : 'Shop refused to sign'}
        </Text>
      </Pressable>

      <Button
        label={state.refusedToSign ? 'Record refusal and continue' : 'Confirm pen signature'}
        onPress={() => void handleSubmit()}
        busy={busy}
        disabledReason={disabledReason}
      />
    </View>
  );
}
