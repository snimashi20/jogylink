import { Text, View } from 'react-native';
import { theme } from '../theme';
import { Button } from './Button';

export interface PosEmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Native C12 Empty State card sized for the POS screen. */
export function EmptyState({ title, description, actionLabel, onAction }: PosEmptyStateProps) {
  return (
    <View
      accessibilityRole="summary"
      style={{
        borderWidth: 2,
        borderColor: theme.colors.border,
        borderRadius: 12,
        padding: 24,
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <Text
        style={{
          fontSize: 22,
          fontWeight: '700',
          color: theme.colors.text,
          textAlign: 'center',
        }}
      >
        {title}
      </Text>
      {description ? (
        <Text
          style={{
            fontSize: theme.minText,
            color: theme.colors.muted,
            textAlign: 'center',
          }}
        >
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <View style={{ width: '100%', marginTop: 6 }}>
          <Button label={actionLabel} onPress={onAction} />
        </View>
      ) : null}
    </View>
  );
}
