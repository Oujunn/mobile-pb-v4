import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  Platform,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { getStatusInfo, getCategoryInfo } from '../services/panicService';
import {
  OFFICER_STATUS,
  listenToPublicPanics,
  formatOfficerDate,
} from '../services/petugasService';
import PetugasReportDetailModal from '../components/PetugasReportDetailModal';
import { colors, spacing, radius, text, shadows } from '../theme';
import PressableScale from '../components/PressableScale';

const FILTERS = [
  { key: 'semua', label: 'Semua', iconName: 'layers-outline' },
  { key: OFFICER_STATUS.MENUNGGU, label: 'Menunggu', iconName: 'time-outline' },
  { key: OFFICER_STATUS.DIPROSES, label: 'Diproses', iconName: 'sync-outline' },
  { key: OFFICER_STATUS.SELESAI, label: 'Selesai', iconName: 'checkmark-circle-outline' },
];

export default function PetugasReportsScreen() {
  const { user } = useAuth();
  const [reports, setReports] = useState([]);
  const [activeFilter, setActiveFilter] = useState('semua');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [selectedReport, setSelectedReport] = useState(null);
  const [toastMsg, setToastMsg] = useState('');

  useEffect(() => {
    if (!user?.id) {
      setReports([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrorMsg('');

    const unsubscribe = listenToPublicPanics(
      (data) => {
        setReports(data);
        setLoading(false);
        setRefreshing(false);
        setErrorMsg('');
      },
      (err) => {
        setErrorMsg(
          err?.message || 'Gagal terhubung ke server laporan. Periksa koneksi internet Anda.'
        );
        setLoading(false);
        setRefreshing(false);
      }
    );

    return () => {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    };
  }, [user?.id, retryKey]);

  const handleRetry = useCallback(() => {
    setRefreshing(true);
    setRetryKey((prev) => prev + 1);
  }, []);

  const handleSaved = useCallback(({ status, iotReset }) => {
    const label =
      status === OFFICER_STATUS.SELESAI
        ? 'Selesai'
        : status === OFFICER_STATUS.DIPROSES
          ? 'Diproses'
          : 'Menunggu';
    setToastMsg(
      iotReset
        ? `Laporan diperbarui ke "${label}" dan sirine IoT dinonaktifkan.`
        : `Laporan berhasil diperbarui ke "${label}".`
    );
    setTimeout(() => setToastMsg(''), 3500);
  }, []);

  const { counts, filteredReports } = useMemo(() => {
    let menunggu = 0;
    let diproses = 0;
    let selesai = 0;

    reports.forEach((r) => {
      if (r.officerStatus === OFFICER_STATUS.MENUNGGU) menunggu += 1;
      else if (r.officerStatus === OFFICER_STATUS.DIPROSES) diproses += 1;
      else if (r.officerStatus === OFFICER_STATUS.SELESAI) selesai += 1;
    });

    const keyword = searchQuery.trim().toLowerCase();
    const list = reports.filter((r) => {
      if (activeFilter !== 'semua' && r.officerStatus !== activeFilter) {
        return false;
      }
      if (!keyword) return true;
      return (
        r.reporterName.toLowerCase().includes(keyword) ||
        r.address.toLowerCase().includes(keyword) ||
        r.description.toLowerCase().includes(keyword) ||
        r.assignedDevice.toLowerCase().includes(keyword) ||
        r.assignedZone.toLowerCase().includes(keyword) ||
        r.category.toLowerCase().includes(keyword)
      );
    });

    return {
      counts: {
        semua: reports.length,
        [OFFICER_STATUS.MENUNGGU]: menunggu,
        [OFFICER_STATUS.DIPROSES]: diproses,
        [OFFICER_STATUS.SELESAI]: selesai,
      },
      filteredReports: list,
    };
  }, [reports, activeFilter, searchQuery]);

  function renderCard({ item }) {
    const statusInfo = getStatusInfo(item.rawStatus);
    const categoryInfo = item.category ? getCategoryInfo(item.category) : null;

    return (
      <PressableScale
        style={styles.card}
        onPress={() => setSelectedReport(item)}
        activeOpacity={0.88}
        scaleTo={0.985}
        accessibilityRole="button"
        accessibilityLabel={`Laporan ${item.reporterName}, status ${statusInfo.label}, lokasi ${item.address || 'tidak tersedia'}`}
      >
        {/* Top Row */}
        <View style={styles.cardHead}>
          <View style={styles.cardHeadLeft}>
            {categoryInfo ? (
              <View
                style={[
                  styles.catBadge,
                  { backgroundColor: categoryInfo.bg, borderColor: categoryInfo.border },
                ]}
              >
                <Ionicons name={categoryInfo.iconName} size={11} color={categoryInfo.color} />
                <Text style={[styles.catBadgeText, { color: categoryInfo.color }]}>
                  {categoryInfo.label}
                </Text>
              </View>
            ) : (
              <View style={[styles.catBadge, styles.catBadgeFallback]}>
                <Ionicons name="alert-circle-outline" size={11} color={colors.textSecondary} />
                <Text style={styles.catBadgeFallbackText}>Publik</Text>
              </View>
            )}
            <View style={styles.dateRow}>
              <Ionicons name="time-outline" size={12} color={colors.textMuted} />
              <Text style={styles.dateText}>{formatOfficerDate(item.createdAt)}</Text>
            </View>
          </View>

          <View
            style={[
              styles.badge,
              { backgroundColor: statusInfo.bg, borderColor: statusInfo.borderColor },
            ]}
          >
            <Ionicons name={statusInfo.iconName} size={11} color={statusInfo.color} />
            <Text style={[styles.badgeText, { color: statusInfo.color }]}>
              {statusInfo.label}
            </Text>
          </View>
        </View>

        <View style={styles.cardDivider} />

        {/* Reporter & Location */}
        <View style={styles.cardBody}>
          <View style={styles.infoRow}>
            <Ionicons name="person-outline" size={15} color={colors.brandNavy} />
            <Text style={styles.reporterName} numberOfLines={1}>
              {item.reporterName}
            </Text>
          </View>

          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={15} color={colors.textSecondary} />
            <Text style={styles.addressText} numberOfLines={2}>
              {item.address || 'Alamat tidak tersedia'}
            </Text>
          </View>

          {item.description ? (
            <View style={styles.notePreview}>
              <Ionicons name="document-text-outline" size={13} color={colors.textMuted} />
              <Text style={styles.notePreviewText} numberOfLines={2}>
                {item.description}
              </Text>
            </View>
          ) : null}

          {item.officerNote ? (
            <View style={styles.officerNotePreview}>
              <Ionicons name="chatbox-ellipses-outline" size={13} color={colors.brandBlue} />
              <Text style={styles.officerNotePreviewText} numberOfLines={2}>
                Catatan petugas: {item.officerNote}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Meta Footer */}
        <View style={styles.cardFooter}>
          <View style={styles.metaChip}>
            <Ionicons name="hardware-chip-outline" size={12} color={colors.textMuted} />
            <Text style={styles.metaChipText} numberOfLines={1}>
              {item.assignedDevice || '—'}
              {item.assignedZone ? ` • Zona ${item.assignedZone}` : ''}
            </Text>
          </View>
          <View style={styles.detailLink}>
            <Text style={styles.detailLinkText}>Detail & Status</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.brandBlue} />
          </View>
        </View>
      </PressableScale>
    );
  }

  return (
    <View style={styles.root}>
      {/* Header & Summary */}
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <View style={styles.headerTitleWrap}>
            <Text style={styles.headerTitle} accessibilityRole="header">
              Laporan Darurat Publik
            </Text>
            <Text style={styles.headerSub}>Pantau real-time & perbarui penanganan</Text>
          </View>
          {counts[OFFICER_STATUS.MENUNGGU] > 0 ? (
            <View style={styles.urgentBadge}>
              <View style={styles.urgentDot} />
              <Text style={styles.urgentText}>
                {counts[OFFICER_STATUS.MENUNGGU]} Menunggu
              </Text>
            </View>
          ) : null}
        </View>

        {/* Summary Metrics */}
        <View style={styles.statsBanner}>
          <View style={styles.statBox}>
            <Text style={[styles.statNumber, { color: colors.warning }]}>
              {counts[OFFICER_STATUS.MENUNGGU]}
            </Text>
            <Text style={styles.statLabel}>Menunggu</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statNumber, { color: colors.brandBlue }]}>
              {counts[OFFICER_STATUS.DIPROSES]}
            </Text>
            <Text style={styles.statLabel}>Diproses</Text>
          </View>
          <View style={styles.statDivider} />
          <View style={styles.statBox}>
            <Text style={[styles.statNumber, { color: colors.success }]}>
              {counts[OFFICER_STATUS.SELESAI]}
            </Text>
            <Text style={styles.statLabel}>Selesai</Text>
          </View>
        </View>

        {/* Search Input */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cari pelapor, lokasi, perangkat, atau zona..."
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            accessibilityLabel="Cari laporan darurat"
          />
          {searchQuery ? (
            <Pressable
              onPress={() => setSearchQuery('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Hapus kata kunci pencarian"
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>

        {/* Filter Chips */}
        <FlatList
          data={FILTERS}
          keyExtractor={(f) => f.key}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterList}
          renderItem={({ item: f }) => {
            const isActive = activeFilter === f.key;
            return (
              <PressableScale
                style={[styles.chip, isActive && styles.chipActive]}
                onPress={() => setActiveFilter(f.key)}
                activeOpacity={0.8}
                scaleTo={0.96}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`Filter ${f.label}, ${counts[f.key] ?? 0} laporan`}
              >
                <Ionicons
                  name={f.iconName}
                  size={13}
                  color={isActive ? colors.brandNavy : colors.textMuted}
                />
                <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
                  {f.label}
                </Text>
                <View style={[styles.countBadge, isActive && styles.countBadgeActive]}>
                  <Text style={[styles.countBadgeText, isActive && styles.countBadgeTextActive]}>
                    {counts[f.key] ?? 0}
                  </Text>
                </View>
              </PressableScale>
            );
          }}
        />
      </View>

      {/* Success Toast */}
      {toastMsg ? (
        <View style={styles.toastBanner} accessibilityRole="alert">
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={styles.toastText}>{toastMsg}</Text>
        </View>
      ) : null}

      {/* Error Banner */}
      {errorMsg && !loading ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
          <Text style={styles.errorBannerText}>{errorMsg}</Text>
          <Pressable
            style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            onPress={handleRetry}
            accessibilityRole="button"
            accessibilityLabel="Coba sambungkan ulang"
          >
            <Text style={styles.retryBtnText}>Coba Lagi</Text>
          </Pressable>
        </View>
      ) : null}

      {/* List States */}
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.centerText}>Memuat laporan publik...</Text>
        </View>
      ) : filteredReports.length === 0 ? (
        <View style={styles.center}>
          <View style={styles.emptyIconBox}>
            <Ionicons name="clipboard-outline" size={40} color={colors.textMuted} />
          </View>
          <Text style={styles.emptyTitle}>Tidak Ada Laporan</Text>
          <Text style={styles.emptySub}>
            {searchQuery.trim()
              ? `Tidak ditemukan laporan yang cocok dengan "${searchQuery.trim()}".`
              : activeFilter === 'semua'
                ? 'Belum ada laporan darurat publik yang masuk saat ini.'
                : `Tidak ada laporan dengan status "${activeFilter}".`}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredReports}
          keyExtractor={(item) => item.id}
          renderItem={renderCard}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRetry}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
        />
      )}

      <PetugasReportDetailModal
        visible={Boolean(selectedReport)}
        report={selectedReport}
        onClose={() => setSelectedReport(null)}
        onSaved={handleSaved}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    backgroundColor: colors.bgSurface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
    ...shadows.sm,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: spacing.sm,
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: text.lg,
    fontWeight: text.bold,
    color: colors.brandNavy,
  },
  headerSub: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  urgentBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  urgentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginRight: 6,
  },
  urgentText: {
    fontSize: 11,
    fontWeight: text.bold,
    color: colors.primary,
  },
  statsBanner: {
    flexDirection: 'row',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    marginBottom: 10,
    alignItems: 'center',
  },
  statBox: {
    flex: 1,
    alignItems: 'center',
  },
  statNumber: {
    fontSize: text.base,
    fontWeight: text.bold,
    color: colors.textPrimary,
  },
  statLabel: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    marginTop: 1,
    fontWeight: text.medium,
  },
  statDivider: {
    width: 1,
    height: 24,
    backgroundColor: colors.border,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm + 4,
    minHeight: 44,
    marginBottom: 10,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: text.xs,
    color: colors.textPrimary,
    paddingVertical: 8,
  },
  filterList: {
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    minHeight: 36,
    borderRadius: radius.full,
    backgroundColor: colors.bgElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.brandNavyBg,
    borderColor: colors.brandNavyBorder,
  },
  chipText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: text.medium,
  },
  chipTextActive: {
    color: colors.brandNavy,
    fontWeight: text.bold,
  },
  countBadge: {
    backgroundColor: colors.bgMuted,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.full,
  },
  countBadgeActive: {
    backgroundColor: colors.brandNavyBorder,
  },
  countBadgeText: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    fontWeight: text.bold,
  },
  countBadgeTextActive: {
    color: colors.brandNavy,
  },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.successBg,
    borderWidth: 1,
    borderColor: colors.successBorder,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.sm + 2,
  },
  toastText: {
    flex: 1,
    fontSize: text.xs,
    fontWeight: text.semibold,
    color: colors.textPrimary,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    padding: spacing.sm + 2,
  },
  errorBannerText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.danger,
    lineHeight: 16,
  },
  retryBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    fontSize: text.xxs,
    fontWeight: text.bold,
    color: colors.white,
  },
  list: {
    padding: spacing.md,
    paddingBottom: Platform.OS === 'ios' ? 110 : 90,
  },
  card: {
    backgroundColor: colors.bgSurface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    overflow: 'hidden',
    ...shadows.sm,
  },
  cardHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 12,
    paddingBottom: 8,
    gap: spacing.sm,
  },
  cardHeadLeft: {
    flex: 1,
    alignItems: 'flex-start',
    gap: 4,
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  catBadgeText: {
    fontSize: text.xxs,
    fontWeight: text.bold,
  },
  catBadgeFallback: {
    backgroundColor: colors.bgElevated,
    borderColor: colors.border,
  },
  catBadgeFallbackText: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    fontWeight: text.semibold,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dateText: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: text.xxs,
    fontWeight: text.bold,
  },
  cardDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginHorizontal: 12,
  },
  cardBody: {
    padding: 12,
    gap: 6,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  reporterName: {
    flex: 1,
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.textPrimary,
  },
  addressText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.textSecondary,
    lineHeight: 17,
  },
  notePreview: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 8,
    marginTop: 2,
  },
  notePreviewText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.textSecondary,
    lineHeight: 16,
  },
  officerNotePreview: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.infoBg,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    padding: 8,
  },
  officerNotePreviewText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.brandNavy,
    lineHeight: 16,
    fontWeight: text.medium,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: spacing.sm,
  },
  metaChip: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaChipText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: text.medium,
  },
  detailLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  detailLinkText: {
    fontSize: 11,
    color: colors.brandBlue,
    fontWeight: text.bold,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
  },
  centerText: {
    color: colors.textSecondary,
    fontSize: text.sm,
    marginTop: spacing.md,
  },
  emptyIconBox: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: text.base,
    fontWeight: text.bold,
    color: colors.textPrimary,
  },
  emptySub: {
    fontSize: text.xs,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
    maxWidth: 280,
  },
  pressed: {
    opacity: 0.8,
  },
});
