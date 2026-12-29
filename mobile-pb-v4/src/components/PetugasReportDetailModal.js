import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Modal,
  ScrollView,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getStatusInfo, getCategoryInfo } from '../services/panicService';
import {
  OFFICER_STATUS_OPTIONS,
  updatePublicPanicReport,
  formatOfficerDate,
} from '../services/petugasService';
import { colors, spacing, radius, text, shadows } from '../theme';

export default function PetugasReportDetailModal({
  visible,
  report,
  onClose,
  onSaved,
}) {
  const [baselineReport, setBaselineReport] = useState(null);
  const [selectedStatus, setSelectedStatus] = useState('menunggu');
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [conflictData, setConflictData] = useState(null);

  const submitLockRef = useRef(false);

  useEffect(() => {
    if (visible && report) {
      setBaselineReport(report);
      setSelectedStatus(report.officerStatus || 'menunggu');
      setNoteInput(report.officerNote || '');
      setErrorMsg('');
      setInfoMsg('');
      setConflictData(null);
      setShowConfirmModal(false);
      submitLockRef.current = false;
    }
  }, [visible, report?.id]);

  if (!visible || !report) return null;

  const statusInfo = getStatusInfo(baselineReport?.rawStatus || report.rawStatus);
  const categoryInfo = report.category ? getCategoryInfo(report.category) : null;
  const hasPhone = Boolean(report.phone);
  const hasMapTarget = Boolean(report.locationUrl || report.hasValidCoords);

  const trimmedNote = noteInput.trim();
  const statusChanged = (baselineReport?.officerStatus || report.officerStatus) !== selectedStatus;
  const noteChanged = (baselineReport?.officerNote || report.officerNote || '') !== trimmedNote;
  const hasChanges = statusChanged || noteChanged;

  function openMaps() {
    if (!hasMapTarget) return;
    const url = report.locationUrl
      ? report.locationUrl
      : Platform.select({
          ios: `maps:0,0?q=${report.latitude},${report.longitude}`,
          android: `geo:0,0?q=${report.latitude},${report.longitude}`,
          default: `https://www.google.com/maps/search/?api=1&query=${report.latitude},${report.longitude}`,
        });

    Linking.openURL(url).catch(() => {
      if (report.hasValidCoords) {
        Linking.openURL(
          `https://www.google.com/maps/search/?api=1&query=${report.latitude},${report.longitude}`
        ).catch(() => {
          setErrorMsg('Gagal membuka aplikasi peta.');
        });
      } else {
        setErrorMsg('Tautan lokasi tidak dapat dibuka.');
      }
    });
  }

  function callReporter() {
    if (!hasPhone) return;
    const cleaned = report.phone.replace(/[^\d+]/g, '');
    if (!cleaned) {
      setErrorMsg('Nomor telepon pelapor tidak valid.');
      return;
    }
    Linking.openURL(`tel:${cleaned}`).catch(() => {
      setErrorMsg('Perangkat tidak dapat membuka panggilan telepon.');
    });
  }

  function handleRequestSave() {
    if (saving || submitLockRef.current) return;
    setErrorMsg('');
    setInfoMsg('');

    if (!hasChanges) {
      setInfoMsg('Tidak ada perubahan status atau catatan untuk disimpan.');
      return;
    }
    setShowConfirmModal(true);
  }

  async function executeSave(forceOverwrite = false) {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setShowConfirmModal(false);
    setSaving(true);
    setErrorMsg('');
    setInfoMsg('');

    try {
      const result = await updatePublicPanicReport({
        reportId: report.id,
        baselineReport,
        nextStatus: selectedStatus,
        nextNote: trimmedNote,
        forceOverwrite,
      });

      if (result.conflict) {
        setConflictData(result.latestReport);
        return;
      }

      setConflictData(null);

      if (result.noChanges) {
        setInfoMsg('Data laporan di server sudah sama dengan pilihan Anda.');
        setBaselineReport(result.latestReport);
        return;
      }

      if (typeof onSaved === 'function') {
        onSaved({
          reportId: report.id,
          status: selectedStatus,
          note: trimmedNote,
          iotReset: Boolean(result.iotResult?.reset),
        });
      }
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Gagal menyimpan pembaruan laporan. Periksa koneksi internet Anda.');
    } finally {
      setSaving(false);
      submitLockRef.current = false;
    }
  }

  function handleReloadLatest() {
    if (!conflictData) return;
    setBaselineReport(conflictData);
    setSelectedStatus(conflictData.officerStatus || 'menunggu');
    setNoteInput(conflictData.officerNote || '');
    setConflictData(null);
    setInfoMsg('Data terbaru dari server telah dimuat ulang.');
  }

  const nextStatusLabel =
    OFFICER_STATUS_OPTIONS.find((opt) => opt.value === selectedStatus)?.label || selectedStatus;

  return (
    <>
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (!saving) onClose();
        }}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.backdrop}
        >
          <View style={styles.sheet}>
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.headerTextWrap}>
                <Text style={styles.headerTitle} accessibilityRole="header">
                  Detail Laporan
                </Text>
                <Text style={styles.headerSub} numberOfLines={1}>
                  ID: {report.id}
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
                onPress={onClose}
                disabled={saving}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Tutup detail laporan"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Status & Category Row */}
              <View style={styles.badgeRow}>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: statusInfo.bg, borderColor: statusInfo.borderColor },
                  ]}
                >
                  <Ionicons name={statusInfo.iconName} size={12} color={statusInfo.color} />
                  <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
                    {statusInfo.label}
                  </Text>
                </View>

                {categoryInfo ? (
                  <View
                    style={[
                      styles.catBadge,
                      { backgroundColor: categoryInfo.bg, borderColor: categoryInfo.border },
                    ]}
                  >
                    <Ionicons name={categoryInfo.iconName} size={12} color={categoryInfo.color} />
                    <Text style={[styles.catBadgeText, { color: categoryInfo.color }]}>
                      {categoryInfo.label}
                    </Text>
                  </View>
                ) : (
                  <View style={[styles.catBadge, styles.catBadgeFallback]}>
                    <Ionicons name="help-circle-outline" size={12} color={colors.textSecondary} />
                    <Text style={styles.catBadgeFallbackText}>Kategori tidak tersedia</Text>
                  </View>
                )}
              </View>

              {/* Inline Messages */}
              {errorMsg ? (
                <View style={styles.errorBox} accessibilityRole="alert">
                  <Ionicons name="alert-circle" size={16} color={colors.danger} />
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              ) : null}

              {infoMsg ? (
                <View style={styles.infoBox}>
                  <Ionicons name="information-circle" size={16} color={colors.brandBlue} />
                  <Text style={styles.infoText}>{infoMsg}</Text>
                </View>
              ) : null}

              {/* Conflict Banner */}
              {conflictData ? (
                <View style={styles.conflictBox} accessibilityRole="alert">
                  <View style={styles.conflictHead}>
                    <Ionicons name="warning" size={18} color={colors.warning} />
                    <Text style={styles.conflictTitle}>Laporan Sudah Diubah Petugas Lain</Text>
                  </View>
                  <Text style={styles.conflictDesc}>
                    Status terbaru di server:{' '}
                    <Text style={styles.boldText}>{conflictData.officerStatus.toUpperCase()}</Text>
                    {conflictData.officerNote
                      ? `\nCatatan terbaru: "${conflictData.officerNote}"`
                      : '\nCatatan terbaru: (kosong)'}
                  </Text>
                  <View style={styles.conflictActions}>
                    <Pressable
                      style={({ pressed }) => [styles.conflictBtnReload, pressed && styles.pressed]}
                      onPress={handleReloadLatest}
                      accessibilityRole="button"
                      accessibilityLabel="Muat data terbaru"
                    >
                      <Text style={styles.conflictBtnReloadText}>Muat Terbaru</Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [styles.conflictBtnOverwrite, pressed && styles.pressed]}
                      onPress={() => executeSave(true)}
                      disabled={saving}
                      accessibilityRole="button"
                      accessibilityLabel="Tetap timpa perubahan"
                    >
                      <Text style={styles.conflictBtnOverwriteText}>Tetap Timpa</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              {/* Reporter & Incident Info */}
              <View style={styles.infoCard}>
                <DetailRow icon="person-outline" label="Pelapor" value={report.reporterName} />
                <DetailRow
                  icon="call-outline"
                  label="Telepon"
                  value={report.phone || 'Tidak tersedia'}
                  muted={!hasPhone}
                />
                <DetailRow
                  icon="time-outline"
                  label="Waktu Laporan"
                  value={formatOfficerDate(report.createdAt)}
                />
                {report.updatedAt ? (
                  <DetailRow
                    icon="refresh-outline"
                    label="Terakhir Diperbarui"
                    value={formatOfficerDate(report.updatedAt)}
                  />
                ) : null}
                <DetailRow
                  icon="document-text-outline"
                  label="Deskripsi"
                  value={report.description || 'Tidak ada deskripsi'}
                  muted={!report.description}
                />
                <DetailRow
                  icon="location-outline"
                  label="Alamat"
                  value={report.address || 'Alamat tidak tersedia'}
                  muted={!report.address}
                />
                <DetailRow
                  icon="navigate-outline"
                  label="Koordinat"
                  value={
                    report.hasValidCoords
                      ? `${report.latitude.toFixed(6)}, ${report.longitude.toFixed(6)}`
                      : 'Tidak tersedia'
                  }
                  muted={!report.hasValidCoords}
                />
                <DetailRow
                  icon="hardware-chip-outline"
                  label="Perangkat"
                  value={report.assignedDevice || 'Tidak tercantum'}
                  muted={!report.assignedDevice}
                />
                <DetailRow
                  icon="map-outline"
                  label="Zona"
                  value={report.assignedZone || 'Tidak tercantum'}
                  muted={!report.assignedZone}
                  isLast
                />
              </View>

              {/* Quick Actions: Maps & Call */}
              <View style={styles.actionRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.actionBtnMaps,
                    !hasMapTarget && styles.actionBtnDisabled,
                    pressed && hasMapTarget && styles.pressed,
                  ]}
                  onPress={openMaps}
                  disabled={!hasMapTarget}
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasMapTarget ? 'Buka lokasi di Google Maps' : 'Lokasi peta tidak tersedia'
                  }
                  accessibilityState={{ disabled: !hasMapTarget }}
                >
                  <Ionicons
                    name="map-outline"
                    size={16}
                    color={hasMapTarget ? colors.brandBlue : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      { color: hasMapTarget ? colors.brandBlue : colors.textMuted },
                    ]}
                  >
                    {hasMapTarget ? 'Buka Maps' : 'Maps Kosong'}
                  </Text>
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.actionBtnCall,
                    !hasPhone && styles.actionBtnDisabled,
                    pressed && hasPhone && styles.pressed,
                  ]}
                  onPress={callReporter}
                  disabled={!hasPhone}
                  accessibilityRole="button"
                  accessibilityLabel={
                    hasPhone ? 'Hubungi pelapor melalui telepon' : 'Nomor telepon pelapor tidak tersedia'
                  }
                  accessibilityState={{ disabled: !hasPhone }}
                >
                  <Ionicons
                    name="call-outline"
                    size={16}
                    color={hasPhone ? colors.success : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      { color: hasPhone ? colors.success : colors.textMuted },
                    ]}
                  >
                    {hasPhone ? 'Hubungi Pelapor' : 'Telepon Kosong'}
                  </Text>
                </Pressable>
              </View>

              {/* Update Status Form */}
              <View style={styles.formSection}>
                <Text style={styles.sectionHeading}>Ubah Status Penanganan</Text>
                <View style={styles.radioGroup}>
                  {OFFICER_STATUS_OPTIONS.map((opt) => {
                    const isSelected = selectedStatus === opt.value;
                    const optBadge = getStatusInfo(opt.value);
                    return (
                      <Pressable
                        key={opt.value}
                        style={({ pressed }) => [
                          styles.radioCard,
                          isSelected && {
                            borderColor: optBadge.color,
                            backgroundColor: optBadge.bg,
                          },
                          pressed && styles.pressed,
                        ]}
                        onPress={() => {
                          setSelectedStatus(opt.value);
                          setInfoMsg('');
                        }}
                        disabled={saving}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: isSelected, disabled: saving }}
                        accessibilityLabel={`Status ${opt.label}: ${opt.description}`}
                      >
                        <View style={styles.radioLeft}>
                          <Ionicons
                            name={opt.iconName}
                            size={18}
                            color={isSelected ? optBadge.color : colors.textSecondary}
                          />
                          <View style={styles.radioTextWrap}>
                            <Text
                              style={[
                                styles.radioLabel,
                                isSelected && { color: optBadge.color, fontWeight: text.bold },
                              ]}
                            >
                              {opt.label}
                            </Text>
                            <Text style={styles.radioDesc}>{opt.description}</Text>
                          </View>
                        </View>
                        <Ionicons
                          name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                          size={20}
                          color={isSelected ? optBadge.color : colors.borderDark}
                        />
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={[styles.sectionHeading, { marginTop: spacing.md }]}>
                  Catatan Petugas
                </Text>
                <TextInput
                  style={styles.noteInput}
                  value={noteInput}
                  onChangeText={(v) => {
                    setNoteInput(v);
                    if (infoMsg) setInfoMsg('');
                  }}
                  placeholder="Tulis tindakan atau catatan penanganan petugas..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                  numberOfLines={3}
                  editable={!saving}
                  textAlignVertical="top"
                  accessibilityLabel="Catatan petugas"
                />
                {selectedStatus !== 'menunggu' && statusChanged && report.assignedDevice ? (
                  <Text style={styles.helperText}>
                    Saat status diubah ke {nextStatusLabel}, sinyal sirine perangkat{' '}
                    {report.assignedDevice} akan dinonaktifkan jika masih terkait dengan laporan ini.
                  </Text>
                ) : null}
              </View>
            </ScrollView>

            {/* Footer Buttons */}
            <View style={styles.footer}>
              <Pressable
                style={({ pressed }) => [styles.btnCancel, pressed && styles.pressed]}
                onPress={onClose}
                disabled={saving}
                accessibilityRole="button"
                accessibilityLabel="Tutup"
              >
                <Text style={styles.btnCancelText}>Tutup</Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.btnSave,
                  (saving || !hasChanges) && styles.btnSaveDisabled,
                  pressed && !saving && hasChanges && styles.pressed,
                ]}
                onPress={handleRequestSave}
                disabled={saving || !hasChanges}
                accessibilityRole="button"
                accessibilityLabel="Simpan perubahan status dan catatan"
                accessibilityState={{ disabled: saving || !hasChanges, busy: saving }}
              >
                {saving ? (
                  <ActivityIndicator size="small" color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="save-outline" size={16} color={colors.white} />
                    <Text style={styles.btnSaveText}>Simpan Perubahan</Text>
                  </>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Confirmation Modal */}
      <Modal
        visible={showConfirmModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowConfirmModal(false)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="help-circle-outline" size={32} color={colors.brandNavy} />
            </View>
            <Text style={styles.confirmTitle}>Konfirmasi Pembaruan</Text>
            <Text style={styles.confirmDesc}>
              {statusChanged
                ? `Status laporan akan diubah menjadi "${nextStatusLabel}".`
                : 'Catatan petugas akan diperbarui tanpa mengubah status.'}
              {noteChanged ? '\nPerubahan catatan petugas akan ikut disimpan.' : ''}
            </Text>
            <View style={styles.confirmBtnRow}>
              <Pressable
                style={({ pressed }) => [styles.confirmBtnCancel, pressed && styles.pressed]}
                onPress={() => setShowConfirmModal(false)}
                accessibilityRole="button"
                accessibilityLabel="Batal menyimpan"
              >
                <Text style={styles.confirmBtnCancelText}>Batal</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.confirmBtnOk, pressed && styles.pressed]}
                onPress={() => executeSave(false)}
                accessibilityRole="button"
                accessibilityLabel="Ya, simpan perubahan"
              >
                <Text style={styles.confirmBtnOkText}>Ya, Simpan</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function DetailRow({ icon, label, value, muted = false, isLast = false }) {
  return (
    <View style={[styles.detailRow, !isLast && styles.detailRowBorder]}>
      <View style={styles.detailLabelWrap}>
        <Ionicons name={icon} size={14} color={colors.textMuted} />
        <Text style={styles.detailLabel}>{label}</Text>
      </View>
      <Text style={[styles.detailValue, muted && styles.detailValueMuted]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bgSurface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '92%',
    paddingTop: spacing.md,
    ...shadows.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTextWrap: {
    flex: 1,
    marginRight: spacing.sm,
  },
  headerTitle: {
    fontSize: text.lg,
    fontWeight: text.bold,
    color: colors.brandNavy,
  },
  headerSub: {
    fontSize: text.xxs,
    color: colors.textMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    paddingHorizontal: spacing.md,
  },
  scrollContent: {
    paddingVertical: spacing.md,
    paddingBottom: spacing.lg,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: text.xs,
    fontWeight: text.bold,
  },
  catBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  catBadgeText: {
    fontSize: text.xs,
    fontWeight: text.bold,
  },
  catBadgeFallback: {
    backgroundColor: colors.bgElevated,
    borderColor: colors.border,
  },
  catBadgeFallbackText: {
    fontSize: text.xs,
    color: colors.textSecondary,
    fontWeight: text.medium,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  errorText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.danger,
    lineHeight: 18,
  },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.infoBg,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    borderRadius: radius.md,
    padding: spacing.sm + 2,
    marginBottom: spacing.md,
  },
  infoText: {
    flex: 1,
    fontSize: text.xs,
    color: colors.brandNavy,
    lineHeight: 18,
  },
  conflictBox: {
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  conflictHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    marginBottom: 4,
  },
  conflictTitle: {
    fontSize: text.xs,
    fontWeight: text.bold,
    color: colors.textPrimary,
    flex: 1,
  },
  conflictDesc: {
    fontSize: text.xs,
    color: colors.textSecondary,
    lineHeight: 18,
    marginBottom: spacing.sm,
  },
  boldText: {
    fontWeight: text.bold,
    color: colors.textPrimary,
  },
  conflictActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  conflictBtnReload: {
    flex: 1,
    minHeight: 44,
    backgroundColor: colors.bgSurface,
    borderWidth: 1,
    borderColor: colors.brandNavyBorder,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  conflictBtnReloadText: {
    fontSize: text.xs,
    fontWeight: text.bold,
    color: colors.brandNavy,
  },
  conflictBtnOverwrite: {
    flex: 1,
    minHeight: 44,
    backgroundColor: colors.warning,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  conflictBtnOverwriteText: {
    fontSize: text.xs,
    fontWeight: text.bold,
    color: colors.white,
  },
  infoCard: {
    backgroundColor: colors.bg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    marginBottom: spacing.md,
  },
  detailRow: {
    paddingVertical: spacing.sm,
  },
  detailRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  detailLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  detailLabel: {
    fontSize: text.xxs,
    fontWeight: text.semibold,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  detailValue: {
    fontSize: text.sm,
    color: colors.textPrimary,
    fontWeight: text.medium,
    lineHeight: 20,
  },
  detailValueMuted: {
    color: colors.textMuted,
    fontStyle: 'italic',
    fontWeight: text.normal,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  actionBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
  },
  actionBtnMaps: {
    backgroundColor: colors.infoBg,
    borderColor: colors.infoBorder,
  },
  actionBtnCall: {
    backgroundColor: colors.successBg,
    borderColor: colors.successBorder,
  },
  actionBtnDisabled: {
    backgroundColor: colors.bgElevated,
    borderColor: colors.border,
  },
  actionBtnText: {
    fontSize: text.xs,
    fontWeight: text.bold,
  },
  formSection: {
    marginTop: spacing.xs,
  },
  sectionHeading: {
    fontSize: text.xs,
    fontWeight: text.bold,
    color: colors.brandNavy,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
  },
  radioGroup: {
    gap: spacing.sm,
  },
  radioCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    backgroundColor: colors.bg,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  radioLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flex: 1,
    marginRight: spacing.sm,
  },
  radioTextWrap: {
    flex: 1,
  },
  radioLabel: {
    fontSize: text.sm,
    fontWeight: text.semibold,
    color: colors.textPrimary,
  },
  radioDesc: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    marginTop: 1,
  },
  noteInput: {
    minHeight: 84,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderDark,
    borderRadius: radius.md,
    padding: spacing.sm + 4,
    fontSize: text.sm,
    color: colors.textPrimary,
    lineHeight: 20,
  },
  helperText: {
    fontSize: text.xxs,
    color: colors.textSecondary,
    marginTop: spacing.xs + 2,
    lineHeight: 16,
  },
  footer: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: Platform.OS === 'ios' ? spacing.lg : spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bgSurface,
  },
  btnCancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderDark,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgSurface,
  },
  btnCancelText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.textSecondary,
  },
  btnSave: {
    flex: 1.8,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.brandNavy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...shadows.navy,
  },
  btnSaveDisabled: {
    opacity: 0.5,
  },
  btnSaveText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.white,
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 340,
    backgroundColor: colors.bgSurface,
    borderRadius: radius.xl,
    padding: spacing.lg,
    alignItems: 'center',
    ...shadows.lg,
  },
  confirmIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.brandNavyBg,
    borderWidth: 1,
    borderColor: colors.brandNavyBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  confirmTitle: {
    fontSize: text.lg,
    fontWeight: text.bold,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
    textAlign: 'center',
  },
  confirmDesc: {
    fontSize: text.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: spacing.lg,
  },
  confirmBtnRow: {
    flexDirection: 'row',
    width: '100%',
    gap: spacing.sm,
  },
  confirmBtnCancel: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderDark,
    backgroundColor: colors.bgElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnCancelText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.textSecondary,
  },
  confirmBtnOk: {
    flex: 1.2,
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.brandNavy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnOkText: {
    fontSize: text.sm,
    fontWeight: text.bold,
    color: colors.white,
  },
  pressed: {
    opacity: 0.8,
  },
});
