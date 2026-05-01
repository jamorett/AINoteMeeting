// ======================================
// Settings Screen
// ======================================
import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Card } from '../../src/components';
import { useAuthStore } from '../../src/stores/authStore';
import { colors, spacing, typography, borderRadius } from '../../src/theme';

function SettingsRow({
  icon,
  label,
  value,
  onPress,
  danger,
}: {
  icon: string;
  label: string;
  value?: string;
  onPress?: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.rowLeft}>
        <Ionicons
          name={icon as any}
          size={20}
          color={danger ? colors.error : colors.textSecondary}
        />
        <Text
          style={[
            typography.body,
            { color: danger ? colors.error : colors.textPrimary, marginLeft: spacing.md },
          ]}
        >
          {label}
        </Text>
      </View>
      <View style={styles.rowRight}>
        {value && (
          <Text style={[typography.caption, { color: colors.textTertiary, marginRight: spacing.sm }]}>
            {value}
          </Text>
        )}
        {onPress && (
          <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
        )}
      </View>
    </Pressable>
  );
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { logout, user } = useAuthStore();

  const handleLogout = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: logout },
    ]);
  };

  return (
    <ScrollView
      style={[styles.container, { paddingTop: insets.top }]}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[typography.hero, { color: colors.textPrimary, paddingHorizontal: spacing['2xl'] }]}>
        Settings
      </Text>

      {/* Account */}
      <View style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>ACCOUNT</Text>
        <Card variant="elevated" padding="xs" style={styles.sectionCard}>
          <SettingsRow icon="person-outline" label="Profile" value={user?.fullName} />
          <View style={styles.divider} />
          <SettingsRow icon="mail-outline" label="Email" value={user?.email} />
        </Card>
      </View>

      {/* Meeting Preferences */}
      <View style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>MEETING PREFERENCES</Text>
        <Card variant="elevated" padding="xs" style={styles.sectionCard}>
          <SettingsRow icon="language-outline" label="Default Language" value="English" onPress={() => {}} />
          <View style={styles.divider} />
          <SettingsRow icon="mic-outline" label="Audio Quality" value="High" onPress={() => {}} />
          <View style={styles.divider} />
          <SettingsRow icon="shield-checkmark-outline" label="Consent Mode" value="In-App" onPress={() => {}} />
        </Card>
      </View>

      {/* Privacy & Storage */}
      <View style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>PRIVACY & STORAGE</Text>
        <Card variant="elevated" padding="xs" style={styles.sectionCard}>
          <SettingsRow icon="time-outline" label="Audio Retention" value="90 days" onPress={() => {}} />
          <View style={styles.divider} />
          <SettingsRow icon="trash-outline" label="Clear Local Data" onPress={() => {}} />
        </Card>
      </View>

      {/* Integrations */}
      <View style={styles.section}>
        <Text style={[typography.label, styles.sectionLabel]}>INTEGRATIONS</Text>
        <Card variant="elevated" padding="xs" style={styles.sectionCard}>
          <SettingsRow icon="logo-buffer" label="Coda" value="Connected" onPress={() => {}} />
        </Card>
      </View>

      {/* Sign Out */}
      <View style={styles.section}>
        <Card variant="elevated" padding="xs" style={styles.sectionCard}>
          <SettingsRow icon="log-out-outline" label="Sign Out" onPress={handleLogout} danger />
        </Card>
      </View>

      <Text style={[typography.small, { color: colors.textTertiary, textAlign: 'center', marginTop: spacing['2xl'] }]}>
        Meeting Intelligence v0.1.0
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: {
    paddingTop: spacing.xl,
    paddingBottom: spacing['6xl'],
  },
  section: {
    marginTop: spacing['2xl'],
    paddingHorizontal: spacing['2xl'],
  },
  sectionLabel: {
    color: colors.textTertiary,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  sectionCard: {
    borderRadius: borderRadius.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md + 2,
    paddingHorizontal: spacing.lg,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginLeft: spacing['4xl'],
  },
});
