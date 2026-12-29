import React, { useState } from 'react';
import { View, Text, StyleSheet, Modal, Pressable, ScrollView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { colors, spacing, radius, text, shadows } from '../theme';
import PressableScale from '../components/PressableScale';

export default function WebOnlyRoleScreen() {
  const { user, logout, startLogout } = useAuth();
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const rawRole = String(user?.role || '').trim() || 'tidak dikenal';
  const roleLabel = user?.roleLabel || rawRole;
  const displayName = user?.name || user?.username || 'Pengguna';

  function handleConfirmLogout() {
    setShowLogoutModal(false);
    if (typeof startLogout === 'function') {
      startLogout();
    } else {
      logout();
    }
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <View style={styles.iconWrap} accessibilityElementsHidden>
            <Ionicons name="desktop-outline" size={40} color={colors.brandNavy} />
          </View>

          <View style={styles.rolePill}>
            <Ionicons name="shield-outline" size={14} color={colors.brandNavy} />
            <Text style={styles.rolePillText} numberOfLines={1}>
              Peran: {roleLabel} ({rawRole})
            </Text>
          </View>

          <Text style={styles.title} accessibilityRole="header">
            Gunakan Panic Button Web V3
          </Text>

          <Text style={styles.desc}>
            Halo, <Text style={styles.boldText}>{displayName}</Text>. Akun Anda memiliki peran{' '}
            <Text style={styles.boldText}>{rawRole}</Text> yang tidak tersedia di aplikasi mobile ini.
          </Text>

          <View style={styles.noticeBox}>
            <Ionicons name="information-circle" size={18} color={colors.brandBlue} style={styles.noticeIcon} />
            <Text style={styles.noticeText}>
              Aplikasi mobile hanya mendukung peran <Text style={styles.boldText}>user</Text> (Warga Publik) dan{' '}
              <Text style={styles.boldText}>petugas</Text> (Petugas Lapangan). Silakan masuk melalui{' '}
              <Text style={styles.boldText}>Web Command Center V3</Text> untuk mengelola fitur sesuai peran Anda.
            </Text>
          </View>

          <PressableScale
            style={styles.btnLogout}
            onPress={() => setShowLogoutModal(true)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Keluar dari akun"
          >
            <Ionicons name="log-out-outline" size={18} color={colors.white} />
            <Text style={styles.btnLogoutText}>Keluar dari Akun</Text>
          </PressableScale>
        </View>
      </ScrollView>

      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLogoutModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.logoutModalCard}>
            <View style={styles.logoutIconGlow}>
              <View style={styles.logoutIconCircle}>
                <Ionicons name="log-out-outline" size={26} color={colors.danger} />
              </View>
            </View>
            <Text style={styles.logoutTitle}>Konfirmasi Keluar</Text>
            <Text style={styles.logoutMessage}>
              Apakah Anda yakin ingin mengakhiri sesi ini? Anda harus memasukkan kredensial lagi untuk masuk.
            </Text>
            <View style={styles.logoutBtnRow}>
              <Pressable
                style={({ pressed }) => [styles.logoutBtnCancel, pressed && styles.pressed]}
                onPress={() => setShowLogoutModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Batal keluar"
              >
                <Ionicons name="close" size={18} color={colors.textSecondary} />
                <Text style={styles.logoutBtnCancelText}>Batal</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.logoutBtnConfirm, pressed && styles.pressed]}
                onPress={handleConfirmLogout}
                accessibilityRole="button"
                accessibilityLabel="Ya, keluar dari akun"
              >
                <Ionicons name="log-out-outline" size={18} color={colors.white} />
                <Text style={styles.logoutBtnConfirmText}>Ya, Keluar</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    ...shadows.md,
  },
  iconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.brandNavyBg,
    borderWidth: 1.5,
    borderColor: colors.brandNavyBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  rolePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.brandNavyBg,
    borderWidth: 1,
    borderColor: colors.brandNavyBorder,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 6,
    borderRadius: radius.full,
    marginBottom: spacing.md,
    maxWidth: '100%',
  },
  rolePillText: {
    fontSize: text.xs,
    fontWeight: text.bold,
    color: colors.brandNavy,
  },
  title: {
    fontSize: text.xl,
    fontWeight: text.bold,
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  desc: {
    fontSize: text.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.md,
  },
  boldText: {
    fontWeight: text.bold,
    color: colors.textPrimary,
  },
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    width: '100%',
  },
  noticeIcon: {
    marginTop: 2,
  },
  noticeText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.textSecondary,
    lineHeight: 19,
  },
  btnLogout: {
    width: '100%',
    minHeight: 48,
    backgroundColor: colors.danger,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    ...shadows.red,
  },
  btnLogoutText: {
    color: colors.white,
    fontSize: text.sm,
    fontWeight: text.bold,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  logoutModalCard: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.xl,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
    ...shadows.lg,
  },
  logoutIconGlow: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.statusActiveBg,
    borderWidth: 2,
    borderColor: colors.statusActiveBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  logoutIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutTitle: {
    fontSize: text.lg,
    fontWeight: text.extrabold,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  logoutMessage: {
    fontSize: text.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  logoutBtnRow: {
    flexDirection: 'row',
    width: '100%',
    gap: spacing.sm + 4,
  },
  logoutBtnCancel: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.borderDark,
    backgroundColor: colors.bgElevated,
    paddingHorizontal: spacing.sm,
  },
  logoutBtnCancelText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.textSecondary,
    marginLeft: 6,
  },
  logoutBtnConfirm: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.danger,
    paddingHorizontal: spacing.sm,
    ...Platform.select({
      android: { elevation: 3 },
      default: {},
    }),
  },
  logoutBtnConfirmText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.white,
    marginLeft: 6,
  },
  pressed: {
    opacity: 0.8,
  },
});
