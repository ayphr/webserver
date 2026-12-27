import { useEffect, useMemo, useState } from 'react';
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
import { Button, Modal } from '../common';

const WEEKDAYS = [
  { value: 0, label: 'Sunday' },
  { value: 1, label: 'Monday' },
  { value: 2, label: 'Tuesday' },
  { value: 3, label: 'Wednesday' },
  { value: 4, label: 'Thursday' },
  { value: 5, label: 'Friday' },
  { value: 6, label: 'Saturday' },
] as const;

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
    return [...set];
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
      <form className="modal-form" onSubmit={(e) => void handleSubmit(e)}>
        <div className="modal-form__group">
          <label className="modal-form__label" htmlFor="report-name">Report name</label>
          <input
            id="report-name"
            type="text"
            className="modal-form__input"
            placeholder="e.g. Weekly Fleet Summary"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            required
          />
        </div>

        <div className="modal-form__row">
          <div className="modal-form__group">
            <label className="modal-form__label" htmlFor="report-frequency">Frequency</label>
            <select
              id="report-frequency"
              className="modal-form__input"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value as ReportFrequency)}
            >
              {REPORT_FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                </option>
              ))}
            </select>
          </div>

          {frequency === 'weekly' && (
            <div className="modal-form__group">
              <label className="modal-form__label" htmlFor="report-dow">Day of week</label>
              <select
                id="report-dow"
                className="modal-form__input"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
              >
                {WEEKDAYS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            </div>
          )}

          {frequency === 'monthly' && (
            <div className="modal-form__group">
              <label className="modal-form__label" htmlFor="report-dom">Day of month</label>
              <input
                id="report-dom"
                type="number"
                min={1}
                max={28}
                className="modal-form__input"
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Number(e.target.value))}
              />
            </div>
          )}
        </div>

        <div className="modal-form__row">
          <div className="modal-form__group">
            <label className="modal-form__label" htmlFor="report-time">Send time</label>
            <input
              id="report-time"
              type="time"
              className="modal-form__input"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>

          <div className="modal-form__group">
            <label className="modal-form__label" htmlFor="report-tz">Timezone</label>
            <select
              id="report-tz"
              className="modal-form__input"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
            >
              {timezoneOptions.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="modal-form__group">
          <span className="modal-form__label">Content sections</span>
          <div style={{ display: 'grid', gap: 8 }}>
            {REPORT_SECTIONS.map((sec) => {
              const checked = sections.includes(sec);
              return (
                <label
                  key={sec}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSection(sec)}
                  />
                  <span>{REPORT_SECTION_LABELS[sec]}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="modal-form__group">
          <span className="modal-form__label">Recipients (team members)</span>
          <p className="modal-form__hint">PDF reports are emailed to each selected member&apos;s verified account email.</p>
          {members.length === 0 ? (
            <p className="modal-form__hint">No team members found.</p>
          ) : (
            <div style={{ display: 'grid', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
              {members.map((m) => (
                <label
                  key={m.uuid}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={recipientMemberUuids.includes(m.uuid)}
                    onChange={() => toggleMember(m.uuid)}
                  />
                  <span>{m.username}</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>({m.role})</span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="modal-form__group">
          <span className="modal-form__label">Devices</span>
          <p className="modal-form__hint">Leave unchecked to include all devices in your team.</p>
          {devices.length === 0 ? (
            <p className="modal-form__hint">No devices linked yet.</p>
          ) : (
            <div style={{ display: 'grid', gap: 6, maxHeight: 150, overflowY: 'auto' }}>
              {devices.map((d) => (
                <label
                  key={d.serial}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}
                >
                  <input
                    type="checkbox"
                    checked={deviceSerials.includes(d.serial)}
                    onChange={() => toggleDevice(d.serial)}
                  />
                  <span>{d.name}</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>#{d.serial}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {error && (
          <p className="modal-form__error" role="alert">{error}</p>
        )}

        <div className="modal-form__actions">
          <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? 'Saving...' : editing ? 'Save changes' : 'Create report'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
