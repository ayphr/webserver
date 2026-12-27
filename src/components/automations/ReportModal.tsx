import { useEffect, useMemo, useState } from 'react';
import { IconCheck, IconCpu, IconUser } from '@tabler/icons-react';
import {
  REPORT_FREQUENCIES,
  REPORT_SECTIONS,
  REPORT_SECTION_LABELS,
  type AutomatedReport,
  type CreateAutomatedReportInput,
  type Device,
  type ReportFrequency,
  type ReportSection,
  type TeamMember,
} from '@common';
import { Button, Checkbox, Input, Modal, Select } from '../common';

const WEEKDAYS = [
  { value: '0', label: 'Sunday' },
  { value: '1', label: 'Monday' },
  { value: '2', label: 'Tuesday' },
  { value: '3', label: 'Wednesday' },
  { value: '4', label: 'Thursday' },
  { value: '5', label: 'Friday' },
  { value: '6', label: 'Saturday' },
];

const FREQUENCY_OPTIONS = REPORT_FREQUENCIES.map((f) => ({
  value: f,
  label: f.charAt(0).toUpperCase() + f.slice(1),
}));

const COMMON_TIMEZONES = [
  'Australia/Sydney',
  'Australia/Melbourne',
  'Australia/Brisbane',
  'Australia/Perth',
  'Pacific/Auckland',
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Tokyo',
  'Asia/Singapore',
];

function getDefaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function ReportModal({
  isOpen,
  editing,
  devices,
  members,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  editing: AutomatedReport | null;
  devices: Device[];
  members: TeamMember[];
  onClose: () => void;
  onSave: (payload: CreateAutomatedReportInput, editingId?: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [frequency, setFrequency] = useState<ReportFrequency>('weekly');
  const [time, setTime] = useState('08:00');
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [timezone, setTimezone] = useState(getDefaultTimezone);
  const [recipientMemberUuids, setRecipientMemberUuids] = useState<string[]>([]);
  const [deviceSerials, setDeviceSerials] = useState<number[]>([]);
  const [sections, setSections] = useState<ReportSection[]>([...REPORT_SECTIONS]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const timezoneOptions = useMemo(() => {
    const local = getDefaultTimezone();
    const set = new Set([local, ...COMMON_TIMEZONES]);
    if (editing?.schedule.timezone) set.add(editing.schedule.timezone);
    return [...set].map((tz) => ({ value: tz, label: tz }));
  }, [editing?.schedule.timezone]);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setFrequency(editing.schedule.frequency);
      setTime(
        `${String(editing.schedule.hour).padStart(2, '0')}:${String(editing.schedule.minute).padStart(2, '0')}`,
      );
      setDayOfWeek(editing.schedule.dayOfWeek ?? 1);
      setDayOfMonth(editing.schedule.dayOfMonth ?? 1);
      setTimezone(editing.schedule.timezone);
      setRecipientMemberUuids(editing.recipientMemberUuids);
      setDeviceSerials(editing.deviceSerials);
      setSections(editing.sections);
    } else {
      setName('');
      setFrequency('weekly');
      setTime('08:00');
      setDayOfWeek(1);
      setDayOfMonth(1);
      setTimezone(getDefaultTimezone());
      setRecipientMemberUuids(members.length > 0 ? [members[0]!.uuid] : []);
      setDeviceSerials([]);
      setSections([...REPORT_SECTIONS]);
    }
  }, [isOpen, editing, members]);

  const toggleMember = (uuid: string) => {
    setRecipientMemberUuids((prev) =>
      prev.includes(uuid) ? prev.filter((id) => id !== uuid) : [...prev, uuid],
    );
  };

  const toggleDevice = (serial: number) => {
    setDeviceSerials((prev) =>
      prev.includes(serial) ? prev.filter((s) => s !== serial) : [...prev, serial],
    );
  };

  const toggleSection = (section: ReportSection) => {
    setSections((prev) =>
      prev.includes(section) ? prev.filter((s) => s !== section) : [...prev, section],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Enter a report name.');
      return;
    }
    if (recipientMemberUuids.length === 0) {
      setError('Select at least one team member to receive this report.');
      return;
    }
    if (sections.length === 0) {
      setError('Select at least one section to include.');
      return;
    }
    const [hStr, mStr] = time.split(':');
    const hour = Math.max(0, Math.min(23, Number(hStr) || 0));
    const minute = Math.max(0, Math.min(59, Number(mStr) || 0));

    setSubmitting(true);
    try {
      await onSave(
        {
          name: name.trim(),
          schedule: {
            frequency,
            hour,
            minute,
            timezone,
            ...(frequency === 'weekly' ? { dayOfWeek } : {}),
            ...(frequency === 'monthly' ? { dayOfMonth } : {}),
          },
          recipientMemberUuids,
          deviceSerials,
          sections,
        },
        editing?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={editing ? 'Edit automated report' : 'New automated report'}
      size="md"
      showCancel={false}
    >
      <form className="rule-builder" onSubmit={(e) => void handleSubmit(e)}>
        {error && (
          <p className="automations-panel__error" role="alert">
            {error}
          </p>
        )}

        <div className="rule-builder__field">
          <label className="rule-builder__label" htmlFor="report-name">
            Report name
          </label>
          <Input
            id="report-name"
            value={name}
            placeholder="e.g. Weekly Fleet Summary"
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            fullWidth
            required
          />
        </div>

        <div className="rule-builder__section">
          <span className="rule-builder__label">Schedule</span>

          <div className={frequency === 'daily' ? 'rule-builder__field' : 'rule-builder__row-2'}>
            <div className="rule-builder__field">
              <label className="rule-builder__tol-label" htmlFor="report-frequency">
                Frequency
              </label>
              <Select
                id="report-frequency"
                fullWidth
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as ReportFrequency)}
                options={FREQUENCY_OPTIONS}
              />
            </div>

            {frequency === 'weekly' && (
              <div className="rule-builder__field">
                <label className="rule-builder__tol-label" htmlFor="report-dow">
                  Day of week
                </label>
                <Select
                  id="report-dow"
                  fullWidth
                  value={String(dayOfWeek)}
                  onChange={(e) => setDayOfWeek(Number(e.target.value))}
                  options={WEEKDAYS}
                />
              </div>
            )}

            {frequency === 'monthly' && (
              <div className="rule-builder__field">
                <label className="rule-builder__tol-label" htmlFor="report-dom">
                  Day of month
                </label>
                <Input
                  id="report-dom"
                  type="number"
                  min={1}
                  max={28}
                  value={String(dayOfMonth)}
                  onChange={(e) => setDayOfMonth(Number(e.target.value))}
                  fullWidth
                />
              </div>
            )}
          </div>

          <div className="rule-builder__row-2">
            <div className="rule-builder__field">
              <label className="rule-builder__tol-label" htmlFor="report-time">
                Send time
              </label>
              <Input
                id="report-time"
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                fullWidth
              />
            </div>

            <div className="rule-builder__field">
              <label className="rule-builder__tol-label" htmlFor="report-tz">
                Timezone
              </label>
              <Select
                id="report-tz"
                fullWidth
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                options={timezoneOptions}
              />
            </div>
          </div>
        </div>

        <div className="rule-builder__section">
          <span className="rule-builder__label">Content sections</span>
          <div className="rule-builder__field">
            {REPORT_SECTIONS.map((sec) => (
              <Checkbox
                key={sec}
                label={REPORT_SECTION_LABELS[sec]}
                checked={sections.includes(sec)}
                onChange={() => toggleSection(sec)}
              />
            ))}
          </div>
        </div>

        <div className="rule-builder__section">
          <span className="rule-builder__label">Recipients</span>
          {members.length === 0 ? (
            <p className="rule-builder__sql-hint">No team members found.</p>
          ) : (
            <div className="rule-builder__chips">
              {members.map((m) => {
                const active = recipientMemberUuids.includes(m.uuid);
                return (
                  <button
                    key={m.uuid}
                    type="button"
                    aria-pressed={active}
                    className={`rule-builder__chip-toggle ${active ? 'rule-builder__chip-toggle--active' : ''}`}
                    onClick={() => toggleMember(m.uuid)}
                  >
                    <IconUser size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>{m.username}</span>
                    {active && <IconCheck size={13} strokeWidth={1.5} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
          <p className="rule-builder__sql-hint">
            PDF reports are emailed to each selected member&apos;s verified account email.
          </p>
        </div>

        <div className="rule-builder__section">
          <span className="rule-builder__label">Devices</span>
          {devices.length === 0 ? (
            <p className="rule-builder__sql-hint">No devices linked yet.</p>
          ) : (
            <div className="rule-builder__chips">
              {devices.map((d) => {
                const active = deviceSerials.includes(d.serial);
                return (
                  <button
                    key={d.serial}
                    type="button"
                    aria-pressed={active}
                    className={`rule-builder__chip-toggle ${active ? 'rule-builder__chip-toggle--active' : ''}`}
                    onClick={() => toggleDevice(d.serial)}
                  >
                    <IconCpu size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>{d.name}</span>
                    <span className="automations-panel__device-tag">#{d.serial}</span>
                    {active && <IconCheck size={13} strokeWidth={1.5} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
          <p className="rule-builder__sql-hint">
            Leave unselected to include all devices in your team.
          </p>
        </div>

        <div className="rule-builder__footer">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Saving…' : editing ? 'Save' : 'Create report'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
