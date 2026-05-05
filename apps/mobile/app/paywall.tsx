// ======================================
// Paywall Screen (RevenueCat Integration)
// ======================================
import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import Purchases, { PurchasesPackage } from 'react-native-purchases';
import { colors, spacing, typography, borderRadius, shadows } from '../src/theme';

export default function PaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);

  useEffect(() => {
    async function loadOfferings() {
      setIsLoading(true);
      try {
        const offerings = await Purchases.getOfferings();
        if (offerings.current !== null && offerings.current.availablePackages.length !== 0) {
          setPackages(offerings.current.availablePackages);
        }
      } catch (e: any) {
        // Handle error quietly or show alert
        console.warn('Error fetching offerings:', e.message);
      } finally {
        setIsLoading(false);
      }
    }
    loadOfferings();
  }, []);

  const handlePurchase = async (pkg: PurchasesPackage) => {
    setIsPurchasing(true);
    try {
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      if (typeof customerInfo.entitlements.active['pro'] !== 'undefined') {
        Alert.alert('Success', 'Welcome to Pro! Your limits are unlocked.');
        router.back();
      }
    } catch (e: any) {
      if (!e.userCancelled) {
        Alert.alert('Purchase Failed', e.message);
      }
    } finally {
      setIsPurchasing(false);
    }
  };

  const handleRestore = async () => {
    setIsPurchasing(true);
    try {
      const customerInfo = await Purchases.restorePurchases();
      if (typeof customerInfo.entitlements.active['pro'] !== 'undefined') {
        Alert.alert('Restored', 'Your purchases have been restored.');
        router.back();
      } else {
        Alert.alert('Nothing to Restore', 'No active subscription found.');
      }
    } catch (e: any) {
      Alert.alert('Restore Failed', e.message);
    } finally {
      setIsPurchasing(false);
    }
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Pressable onPress={() => router.back()} style={styles.closeButton}>
        <Ionicons name="close" size={28} color={colors.textPrimary} />
      </Pressable>

      <Animated.View entering={FadeInDown.duration(400)} style={styles.content}>
        <View style={styles.iconContainer}>
          <Ionicons name="diamond" size={48} color={colors.accent} />
        </View>

        <Text style={styles.title}>Unlock your Organizational Brain</Text>
        <Text style={styles.subtitle}>
          You've reached the free limit. Upgrade to Pro to capture unlimited meetings and instantly query your entire company's knowledge base.
        </Text>

        <View style={styles.features}>
          {['Unlimited meeting recordings', 'Org-Wide RAG Chat', 'Persistent speaker profiles', 'Export to Coda & Notion'].map((f, i) => (
            <View key={i} style={styles.featureItem}>
              <Ionicons name="checkmark-circle" size={24} color={colors.primary} />
              <Text style={styles.featureText}>{f}</Text>
            </View>
          ))}
        </View>

        <View style={styles.packagesContainer}>
          {isLoading ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : packages.length > 0 ? (
            packages.map((pkg) => (
              <Pressable
                key={pkg.identifier}
                onPress={() => handlePurchase(pkg)}
                disabled={isPurchasing}
                style={styles.packageCard}
              >
                <Text style={styles.packageTitle}>{pkg.product.title}</Text>
                <Text style={styles.packagePrice}>{pkg.product.priceString}</Text>
                <Text style={styles.packageDesc}>{pkg.product.description}</Text>
              </Pressable>
            ))
          ) : (
            // Fallback UI if RevenueCat isn't fully configured yet (for local dev)
            <Pressable onPress={() => Alert.alert('Test Mode', 'RevenueCat not fully configured yet.')} style={styles.packageCard}>
              <Text style={styles.packageTitle}>Pro Monthly</Text>
              <Text style={styles.packagePrice}>$12.00 / mo</Text>
              <Text style={styles.packageDesc}>Unlimited meetings and Org-Wide Chat</Text>
            </Pressable>
          )}
        </View>

        {isPurchasing && <ActivityIndicator style={{ marginTop: 20 }} color={colors.primary} />}

        <View style={{ flex: 1 }} />
        <Pressable onPress={handleRestore} style={styles.restoreButton}>
          <Text style={styles.restoreText}>Restore Purchases</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  closeButton: { padding: spacing.xl, alignSelf: 'flex-start' },
  content: { flex: 1, paddingHorizontal: spacing['2xl'], paddingTop: spacing.xl },
  iconContainer: {
    width: 80, height: 80, borderRadius: 40,
    backgroundColor: colors.accent + '20',
    alignItems: 'center', justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  title: { ...typography.h1, color: colors.textPrimary, marginBottom: spacing.md },
  subtitle: { ...typography.body, color: colors.textSecondary, marginBottom: spacing['2xl'] },
  features: { marginBottom: spacing['2xl'], gap: spacing.md },
  featureItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  featureText: { ...typography.bodyMedium, color: colors.textPrimary },
  packagesContainer: { gap: spacing.md },
  packageCard: {
    backgroundColor: colors.primary,
    padding: spacing.xl,
    borderRadius: borderRadius.lg,
    ...shadows.md,
    alignItems: 'center',
  },
  packageTitle: { ...typography.h3, color: colors.textOnPrimary, marginBottom: 4 },
  packagePrice: { ...typography.h1, color: colors.textOnPrimary, marginBottom: 8 },
  packageDesc: { ...typography.small, color: colors.textOnPrimary, opacity: 0.8 },
  restoreButton: { padding: spacing.xl, alignItems: 'center', marginBottom: spacing.xl },
  restoreText: { ...typography.body, color: colors.textSecondary, textDecorationLine: 'underline' },
});
