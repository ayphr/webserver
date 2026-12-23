import { Skeleton, SkeletonRows } from './Skeleton';
import { useEffect, useRef, useState } from 'react';
import {
  IconBrandGithub,
  IconBrandBluesky,
  IconBrandReddit,
  IconBrandYoutube,
  IconBrandX,
  IconBrandFacebook,
  IconBrandInstagram,
  IconBrandTiktok,
  IconWorld,
  IconX,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { api } from '../../lib/api';
import { BioEditor, BioText, Button, UsernameDisplay, Avatar, DnsChallengeModal, Select } from './index';
import { EmojiText } from './EmojiText';
import { Tooltip } from './Tooltip';
import { countryCodeToFlag } from '@common/utils/country';
import { PunishModal } from './PunishModal';

import { prepareAvatarFile, validateAvatarFile } from '../../lib/image';
import { formatDisplayDate, getRelativeTime } from '../../lib/date';
import type { ProfileCountriesPayload, PublicUser, SocialLinkType, SocialLinks, UserRole, DomainChallengePayload } from '@common';
import { BIO_MAX_LENGTH, DEFAULT_BIO } from '@common';
import {
  SOCIAL_LINK_LABELS,
  SOCIAL_LINK_HANDLE_HINTS,
  SOCIAL_LINK_TYPES,
  buildSocialLinkUrl,
  normalizeSocialHandle,
} from '@common/utils/social';
import './ProfileCard.css';

const SOCIAL_LINK_FIELDS: Array<{ key: SocialLinkType; label: string }> = SOCIAL_LINK_TYPES.map((key) => ({
  key,
  label: SOCIAL_LINK_LABELS[key],
}));

const SOCIAL_LINK_ICONS: Record<SocialLinkType, { label: string; icon: ReactNode }> = {
  website: { label: 'Website', icon: <IconWorld size={16} stroke={1.5} /> },
  youtube: { label: 'YouTube', icon: <IconBrandYoutube size={16} stroke={1.5} /> },
  github: { label: 'GitHub', icon: <IconBrandGithub size={16} stroke={1.5} /> },
  bluesky: { label: 'Bluesky', icon: <IconBrandBluesky size={16} stroke={1.5} /> },
  reddit: { label: 'Reddit', icon: <IconBrandReddit size={16} stroke={1.5} /> },
  x: { label: 'X', icon: <IconBrandX size={16} stroke={1.5} /> },
  facebook: { label: 'Facebook', icon: <IconBrandFacebook size={16} stroke={1.5} /> },
  instagram: { label: 'Instagram', icon: <IconBrandInstagram size={16} stroke={1.5} /> },
  tiktok: { label: 'TikTok', icon: <IconBrandTiktok size={16} stroke={1.5} /> },
};

function getPopulatedSocialKeys(links: SocialLinks): SocialLinkType[] {
  return SOCIAL_LINK_TYPES.filter((key) => {
    const value = links[key];
    return typeof value === 'string' && value.trim().length > 0;
  });
}

export interface ProfileCardProps {
  userUuid: string;
  viewerUuid?: string;
  viewerRole?: UserRole;
  canEditProfile?: boolean;
  isPunishable?: boolean;
  onPunishSelf?: () => void;
  /** When provided, edit mode is driven by the caller (usually the URL). */
  isEditing?: boolean;
  onEditingChange?: (editing: boolean) => void;
}

export const ProfileCard: React.FC<ProfileCardProps> = ({
  userUuid,
  viewerUuid,
  viewerRole,
  canEditProfile = false,
  isPunishable = false,
  onPunishSelf,
  isEditing,
  onEditingChange,
}) => {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [countries, setCountries] = useState<ProfileCountriesPayload['countries']>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [internalEditing, setInternalEditing] = useState(false);
  const [selectedCountry, setSelectedCountry] = useState('');
  const [bio, setBio] = useState('');
  const [socialLinks, setSocialLinks] = useState<SocialLinks>({});
  const [activeSocialKeys, setActiveSocialKeys] = useState<SocialLinkType[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const saveSuccessTimeoutRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (saveSuccessTimeoutRef.current) window.clearTimeout(saveSuccessTimeoutRef.current);
  }, []);
  const [isUpdatingAvatar, setIsUpdatingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isPunishModalOpen, setIsPunishModalOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [isDnsModalOpen, setIsDnsModalOpen] = useState(false);
  const [dnsChallenge, setDnsChallenge] = useState<DomainChallengePayload | null>(null);
  const [isDnsChecking, setIsDnsChecking] = useState(false);
  const [dnsError, setDnsError] = useState<string | null>(null);
  const [dnsSuccess, setDnsSuccess] = useState(false);

  const isEditingProfile = isEditing ?? internalEditing;
  const setEditingProfile = (editing: boolean) => {
    if (isEditing === undefined) setInternalEditing(editing);
    onEditingChange?.(editing);
  };

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      setError(null);

      try {
        const [userData, countryData] = await Promise.all([
          api.users.getByUuid(userUuid),
          api.profile.getCountries(),
        ]);
        setUser(userData.user);
        setCountries(countryData.countries);
        setSelectedCountry(userData.user.country ?? '');
        setBio(userData.user.bio ?? DEFAULT_BIO);
        const nextSocialLinks = userData.user.socialLinks ?? {};
        setSocialLinks(nextSocialLinks);
        setActiveSocialKeys(getPopulatedSocialKeys(nextSocialLinks));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to load profile';
        setError(message);
      } finally {
        setIsLoading(false);
      }
    };

    void load();
  }, [userUuid, reloadToken]);

  const handleSaveProfile = async () => {
    if (!user) return;

    setIsSaving(true);
    setError(null);

    try {
      const updated = await api.profile.editUser(userUuid, {
        country: selectedCountry,
        bio,
        socialLinks,
      });
      setUser(updated);
      if (isSelfProfile) api.users.invalidateMe();
      setSaveSuccess(true);
      if (saveSuccessTimeoutRef.current) window.clearTimeout(saveSuccessTimeoutRef.current);
      saveSuccessTimeoutRef.current = window.setTimeout(() => setSaveSuccess(false), 3000);
      setEditingProfile(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to update profile';
      setError(message);
    } finally {
      setIsSaving(false);
    }
  };

  const openDnsModal = async () => {
    if (!user?.socialLinks?.website) return;
    setDnsError(null);
    setDnsSuccess(false);
    setIsDnsChecking(true);
    try {
      const challenge = await api.profile.requestDomainChallenge({ type: 'website', domain: user.socialLinks.website });
      setDnsChallenge(challenge);
      setIsDnsModalOpen(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load DNS challenge';
      setError(message);
    } finally {
      setIsDnsChecking(false);
    }
  };

  const handleDnsCheck = async () => {
    if (!dnsChallenge) return;
    setIsDnsChecking(true);
    setDnsError(null);
    try {
      const domain = dnsChallenge.domain ?? dnsChallenge.value ?? user?.socialLinks?.website;
      const token = dnsChallenge.token ?? dnsChallenge.challenge ?? dnsChallenge.txtValue;
      const result = await api.profile.verifyDomain({ type: 'website', domain, token });
      setUser(result.user);
      if (isSelfProfile) api.users.invalidateMe();
      setDnsSuccess(true);
      setReloadToken((t) => t + 1);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'TXT record not found or does not match';
      setDnsError(message);
    } finally {
      setIsDnsChecking(false);
    }
  };

  const handleAvatarFileChange = async (file: File | undefined) => {
    if (!user || !file) return;

    const validateError = validateAvatarFile(file);
    if (validateError) {
      setAvatarError(validateError);
      return;
    }

    setIsUpdatingAvatar(true);
    setAvatarError(null);

    try {
      const prepared = await prepareAvatarFile(file);
      const updated = await api.profile.uploadAvatar(prepared, userUuid);
      setUser(updated);
      if (isSelfProfile) api.users.invalidateMe();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to upload avatar';
      setAvatarError(message);
    } finally {
      setIsUpdatingAvatar(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (!user) return;

    setIsUpdatingAvatar(true);
    setAvatarError(null);

    try {
      const updated = await api.profile.removeAvatar(userUuid);
      setUser(updated);
      if (isSelfProfile) api.users.invalidateMe();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to remove avatar';
      setAvatarError(message);
    } finally {
      setIsUpdatingAvatar(false);
    }
  };

  const isStaff = viewerRole === 'staff';
  const isSelfProfile = viewerUuid === user?.uuid;
  const canEditThisProfile = canEditProfile || isSelfProfile || isStaff;
  const canPunishThisProfile = (isPunishable || isStaff) && !!user;

  const invalidSocialLinkKey = SOCIAL_LINK_FIELDS.map(({ key }) => key).find((key) => {
    const handle = socialLinks[key];
    return typeof handle === 'string' && handle.trim().length > 0 && normalizeSocialHandle(key, handle) === null;
  });

  const socialHandleError = invalidSocialLinkKey
    ? `Enter a ${SOCIAL_LINK_LABELS[invalidSocialLinkKey]} handle, not a link`
    : null;

  const bioError = bio.length > BIO_MAX_LENGTH
    ? `Bio must be ${BIO_MAX_LENGTH} characters or fewer`
    : null;

  if (isLoading) {
    return (<div className="profile-card" aria-busy="true" aria-label="Loading profile" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}><div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><Skeleton width={56} height={56} radius={999} /><div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}><Skeleton width={160} height={18} /><Skeleton width={120} height={14} /></div></div><SkeletonRows count={2} height={44} /></div>);
  }

  if (error || !user) {
    return <div className="profile-card profile-card--error">{error || 'Failed to load profile'}</div>;
  }

  const renderedSocialLinks = SOCIAL_LINK_FIELDS.flatMap(({ key }) => {
    const handle = user.socialLinks?.[key];
    if (!handle) return [];

    const href = buildSocialLinkUrl(key, handle);
    return href ? [{ key, label: SOCIAL_LINK_LABELS[key], href }] : [];
  });

  const availableSocialFields = SOCIAL_LINK_FIELDS.filter(
    (field) => !activeSocialKeys.includes(field.key),
  );

  return (
    <div className="profile-card">
      <div className="profile-card__header">
        <div className="profile-card__identity">
          <UsernameDisplay username={user.username} badges={user.badges} country={user.country} avatarUrl={user.avatarUrl} avatarSize={56} />
        </div>
        <div className="profile-card__actions">
          {canEditThisProfile && !isEditingProfile && (
            <Button
              onClick={() => setEditingProfile(true)}
              variant="primary"
            >
              Edit profile
            </Button>
          )}
          {canPunishThisProfile && !isEditingProfile && (
            <Button onClick={() => setIsPunishModalOpen(true)} variant="danger">
              Punish
            </Button>
          )}

          {isEditingProfile && (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setEditingProfile(false);
                  setSelectedCountry(user.country ?? '');
                  setBio(user.bio ?? DEFAULT_BIO);
                  const nextSocialLinks = user.socialLinks ?? {};
                  setSocialLinks(nextSocialLinks);
                  setActiveSocialKeys(getPopulatedSocialKeys(nextSocialLinks));
                  setError(null);
                }}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={handleSaveProfile}
                isLoading={isSaving}
                disabled={isSaving || !!socialHandleError || !!bioError}
              >
                Save
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="profile-card__body">
        {saveSuccess && <p className="profile-card__save-success">Profile saved</p>}
        {!isEditingProfile ? (
          <>
            <div className="profile-card__bio">
              <BioText value={user.bio ?? DEFAULT_BIO} />
            </div>
            <div className="profile-card__meta">
              <p>
                Member since {getRelativeTime(user.createdAt, { detailed: true })} ({formatDisplayDate(user.createdAt)})
              </p>
            </div>
            {(user.country || renderedSocialLinks.length > 0) && (
              <div className="profile-card__footerRow">
                {user.country && (
                  <div className="profile-card__country">
                    <EmojiText>
                      {countryCodeToFlag(user.country)
                        ? `${countryCodeToFlag(user.country)} ${countries.find((c) => c.code === user.country)?.name || 'Unknown'}`
                        : 'Not set'}
                    </EmojiText>
                  </div>
                )}
                {renderedSocialLinks.length > 0 && (
                  <div className="profile-card__socials" aria-label="Social links">
                    {renderedSocialLinks.map(({ key, label, href }) => (
                      <Tooltip key={key} content={label}>
                        <a
                          className="profile-card__social-iconLink"
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={label}
                        >
                          <span className="profile-card__social-icon">{SOCIAL_LINK_ICONS[key].icon}</span>
                        </a>
                      </Tooltip>
                    ))}
                  </div>
                )}
              </div>
            )}
            {renderedSocialLinks.some(({ key }) => key === 'website' && user.socialLinkVerified?.website === false) && (
              <div className="profile-card__verify-banner">
                <span>Website ownership unverified</span>
                <Button type="button" onClick={() => void openDnsModal()} disabled={isDnsChecking} isLoading={isDnsChecking} variant="secondary">
                  Verify
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="profile-card__edit-form">
            <div className="profile-card__form-group">
              <label className="profile-card__form-label">Avatar</label>
              <div className="profile-card__avatar-row">
                <Avatar username={user.username} avatarUrl={user.avatarUrl} size={64} />
                <div className="profile-card__avatar-controls">
                  <div className="profile-card__avatar-actions">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="profile-card__avatar-input"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = '';
                        void handleAvatarFileChange(file);
                      }}
                      disabled={isUpdatingAvatar}
                    />
                    <Button
                      variant="secondary"
                      onClick={() => avatarInputRef.current?.click()}
                      isLoading={isUpdatingAvatar}
                      disabled={isUpdatingAvatar}
                    >
                      Change photo
                    </Button>
                    {user.avatarUrl && (
                      <Button
                        variant="danger"
                        onClick={() => void handleAvatarRemove()}
                        disabled={isUpdatingAvatar}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                  <span className="profile-card__form-hint">PNG, JPEG, WebP, or GIF</span>
                </div>
              </div>
              {avatarError && <p className="profile-card__form-error">{avatarError}</p>}
            </div>

            <div className="profile-card__form-group">
              <label id="bio-label" htmlFor="bio" className="profile-card__form-label">
                Bio
              </label>
              <BioEditor
                id="bio"
                labelledBy="bio-label"
                value={bio}
                onChange={setBio}
                disabled={isSaving}
                maxLength={BIO_MAX_LENGTH}
              />
              {bioError && <p className="profile-card__form-error">{bioError}</p>}
            </div>

            <div className="profile-card__form-group">
              <div className="profile-card__socials-formHeader">
                <label className="profile-card__form-label">Social links</label>
                {activeSocialKeys.length > 0 && (
                  <button
                    type="button"
                    className="profile-card__socials-clearButton"
                    onClick={() => {
                      setSocialLinks({});
                      setActiveSocialKeys([]);
                    }}
                    disabled={isSaving}
                  >
                    Clear all
                  </button>
                )}
              </div>

              <div className="profile-card__socialEditor">
                {activeSocialKeys.map((key) => {
                  const value = socialLinks[key] ?? '';
                  const isRowInvalid = value.trim().length > 0 && normalizeSocialHandle(key, value) === null;
                  const label = SOCIAL_LINK_LABELS[key];

                  return (
                    <div key={key} className="profile-card__socialRow">
                      <div className="profile-card__socialPlatform">
                        <span className="profile-card__socialPlatformIcon">{SOCIAL_LINK_ICONS[key].icon}</span>
                        <span className="profile-card__socialPlatformLabel">{label}</span>
                      </div>

                      <input
                        className={`profile-card__socialValueInput${isRowInvalid ? ' is-invalid' : ''}`}
                        type="text"
                        inputMode="text"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={`${label} handle`}
                        aria-invalid={isRowInvalid}
                        value={value}
                        placeholder={SOCIAL_LINK_HANDLE_HINTS[key]}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setSocialLinks((current) => ({
                            ...current,
                            [key]: nextValue,
                          }));
                        }}
                        disabled={isSaving}
                      />

                      <button
                        type="button"
                        className="profile-card__socialRemoveButton"
                        aria-label={`Remove ${label}`}
                        onClick={() => {
                          setSocialLinks((current) => {
                            const next = { ...current };
                            delete next[key];
                            return next;
                          });
                          setActiveSocialKeys((current) => current.filter((item) => item !== key));
                        }}
                        disabled={isSaving}
                      >
                        <IconX size={16} stroke={1.5} />
                      </button>
                    </div>
                  );
                })}

                {availableSocialFields.length > 0 && (
                  <Select
                    className="profile-card__socialAddSelect"
                    aria-label="Add social link"
                    placeholder="Add social link"
                    value=""
                    onChange={(event) => {
                      const nextKey = event.target.value as SocialLinkType;
                      if (!nextKey) return;
                      setActiveSocialKeys((current) => (current.includes(nextKey) ? current : [...current, nextKey]));
                    }}
                    disabled={isSaving}
                    options={[
                      { value: '', label: 'Add social link' },
                      ...availableSocialFields.map((field) => ({
                        value: field.key,
                        label: field.label,
                      })),
                    ]}
                  />
                )}

                {socialHandleError && (
                  <p className="profile-card__form-error">{socialHandleError}</p>
                )}
              </div>
            </div>

            <div className="profile-card__form-group">
              <label htmlFor="country-select" className="profile-card__form-label">
                Country
              </label>
              <Select
                id="country-select"
                fullWidth
                className="profile-card__form-select"
                value={selectedCountry}
                onChange={(event) => setSelectedCountry(event.target.value)}
                disabled={isSaving}
                options={[
                  { value: '', label: 'Select country' },
                  ...countries.map((country) => ({
                    value: country.code,
                    label: `${country.name}${countryCodeToFlag(country.code) ? ` ${countryCodeToFlag(country.code)}` : ''}`,
                  })),
                ]}
              />
            </div>

            {error && <p className="profile-card__form-error">{error}</p>}
          </div>
        )}
      </div>

      {canPunishThisProfile && user && (
        <PunishModal
          isOpen={isPunishModalOpen}
          userUuid={user.uuid}
          username={user.username}
          onClose={() => setIsPunishModalOpen(false)}
          onPunish={() => setIsPunishModalOpen(false)}
          isSelfPunishment={viewerUuid === userUuid}
          onSelfPunishment={onPunishSelf}
        />
      )}


      <DnsChallengeModal
        isOpen={isDnsModalOpen}
        onClose={() => setIsDnsModalOpen(false)}
        challenge={dnsChallenge}
        onCheck={() => void handleDnsCheck()}
        isChecking={isDnsChecking}
        error={dnsError}
        success={dnsSuccess}
      />
    </div>
  );
};
