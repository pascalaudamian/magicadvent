export type DayStatus = 'empty' | 'draft' | 'scheduled' | 'published';

export type AccessMode = 'public' | 'password' | 'invite';

export type UserRole = 'admin' | 'parent' | 'editor' | 'family_member';

export type ResourceRole = 'owner' | 'editor' | 'viewer';

export type ResourceType = 'calendar' | 'memory_wall';

export type MemoryWallLayout = 'grid' | 'masonry' | 'timeline';

export type InvitationStatus = 'pending' | 'accepted' | 'expired' | 'revoked';

export type MemberAccessStatus = 'pending' | 'active' | 'revoked' | 'expired';

export type ThemeId =
  | 'elegant-christmas'
  | 'scandinavian-cozy'
  | 'baby-wonderland'
  | 'classic-christmas'
  | 'winter-magic'
  | 'midnight-christmas'
  | 'minimal-modern'
  | 'candy-christmas';

export type BackgroundType = 'theme' | 'preset' | 'image' | 'solid' | 'gradient' | 'pattern';

export type BackgroundPatternId =
  | 'none'
  | 'snowflakes'
  | 'stars'
  | 'linen'
  | 'plaid'
  | 'candystripe'
  | 'dots'
  | 'grid'
  | 'clouds'
  | 'frost';

export type FontChoice =
  | 'cormorant'
  | 'playfair'
  | 'fraunces'
  | 'outfit'
  | 'dm-sans'
  | 'plus-jakarta'
  | 'lora';

export type PhotoFrameStyle =
  | 'polaroid'
  | 'minimal-mat'
  | 'gilded'
  | 'frosted'
  | 'gallery-border'
  | 'rounded-mat';

export type ButtonStyleChoice = 'rounded' | 'pill' | 'sharp' | 'outline';

export type DecorativeAccentStyle =
  | 'classic'
  | 'botanical'
  | 'celestial'
  | 'heirloom'
  | 'snowflake'
  | 'minimal'
  | 'playful';

export interface GradientSettings {
  angle: number;
  colors: string[];
}

export interface BackgroundPositionSettings {
  size: 'cover' | 'contain' | 'auto';
  alignment: 'center center' | 'top center' | 'bottom center' | 'left center' | 'right center';
  repeat: 'no-repeat' | 'repeat' | 'repeat-x' | 'repeat-y';
  blur: number; // 0..24 px
  brightness: number; // 50..150 %
  contrast: number; // 60..140 %
}

export interface BackgroundOverlaySettings {
  color: string;
  opacity: number; // 0..85 %
}

export interface BackgroundEffectsSettings {
  enabled: boolean;
  snow: boolean;
  stars: boolean;
  bokeh: boolean;
  particles: boolean;
  intensity: 'subtle' | 'medium' | 'festive';
  pattern: BackgroundPatternId;
  patternOpacity: number; // 0..40 %
}

export interface TypographySettings {
  titleFont: FontChoice;
  bodyFont: FontChoice;
  numberFont: FontChoice;
  titleSize: 'sm' | 'md' | 'lg' | 'xl';
  titleColor: string;
  subtitleColor: string;
  accentColor: string;
}

export interface TileSettings {
  cardBg: string;
  lockedBg: string;
  borderColor: string;
  borderWidth: 0 | 1 | 2;
  radius: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  shadow: 'none' | 'soft' | 'elevated' | 'glow';
  numberColor: string;
  lockedNumberColor: string;
  photoFrameStyle: PhotoFrameStyle;
  buttonStyle: ButtonStyleChoice;
}

export interface CustomDesignSettings {
  decorativeAccents: DecorativeAccentStyle;
  headerStyle: 'frosted' | 'solid' | 'minimal';
  isDark?: boolean;
}

export interface CalendarThemeConfig {
  id?: string;
  calendar_id: string;
  owner_id?: string | null;
  theme_id: ThemeId;
  background_type: BackgroundType;
  background_preset_id: string | null;
  use_same_background_on_mobile: boolean;
  background_color: string;
  gradient_settings: GradientSettings;
  background_position: BackgroundPositionSettings;
  background_overlay: BackgroundOverlaySettings;
  background_effects: BackgroundEffectsSettings;
  typography_settings: TypographySettings;
  tile_settings: TileSettings;
  custom_design_settings: CustomDesignSettings;
  // Signed temporary delivery URLs (never raw storage paths!)
  background_image_url?: string | null;
  background_fallback_url?: string | null;
  background_mobile_variant_url?: string | null;
  mobile_background_image_url?: string | null;
  mobile_background_fallback_url?: string | null;
  has_desktop_image?: boolean;
  has_mobile_image?: boolean;
  updated_at?: string;
}

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  created_at?: string;
}

export interface CalendarSettings {
  id: string;
  owner_id?: string | null;
  owner_user_id?: string | null;
  baby_name: string;
  calendar_title: string;
  description?: string;
  calendar_year: number;
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
  timezone: string; // Default: Europe/Bucharest
  total_days: number;
  hero_title: string;
  hero_subtitle: string;
  countdown_visible: boolean;
  music_enabled: boolean;
  snow_enabled: boolean;
  public_calendar_enabled: boolean;
  access_mode: AccessMode;
  has_family_password?: boolean;
  is_active: boolean;
  is_archived?: boolean;
  created_at?: string;
  updated_at: string;
}

export interface CalendarSummary {
  id: string;
  owner_id?: string | null;
  owner_user_id?: string | null;
  owner_name?: string;
  calendar_title: string;
  description?: string;
  baby_name: string;
  calendar_year: number;
  theme_id: ThemeId;
  access_mode?: AccessMode;
  cover_url?: string | null;
  can_customize_theme: boolean;
  can_edit_content: boolean;
  is_owner: boolean;
  resource_role: ResourceRole;
  sharing_status?: 'private' | 'shared' | 'public';
  shared_members_count?: number;
  days_count?: number;
  photos_count?: number;
  is_archived?: boolean;
  created_at?: string;
  updated_at: string;
}

export type ImageVariantTier =
  | 'thumb_320'
  | 'small_640'
  | 'mobile_1080'
  | 'tablet_1440'
  | 'desktop_1920';

export interface SignedImageVariantUrls {
  width: number;
  height?: number;
  avif_url?: string | null;
  webp_url?: string | null;
  fallback_url: string;
}

export type SignedImageVariantsMap = Partial<Record<ImageVariantTier, SignedImageVariantUrls>>;

export interface StoredImageVariantMetadata {
  width: number;
  height?: number;
  avif_path?: string | null;
  webp_path?: string | null;
  fallback_path: string;
}

export type StoredImageVariantsMap = Partial<Record<ImageVariantTier, StoredImageVariantMetadata>>;

export interface CalendarDayAdmin {
  id: string;
  calendar_id: string;
  day_number: number;
  scheduled_date: string; // YYYY-MM-DD
  storage_path: string | null;
  thumbnail_path: string | null;
  original_path?: string | null;
  original_mime?: string | null;
  image_width?: number | null;
  image_height?: number | null;
  is_animated?: boolean;
  image_variants?: StoredImageVariantsMap | null;
  file_hash: string | null;
  photo_url: string | null;
  thumbnail_url: string | null;
  variants?: SignedImageVariantsMap | null;
  photo_title: string;
  message: string;
  caption: string;
  status: DayStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicCalendarDay {
  day_number: number;
  scheduled_date: string;
  is_unlocked: boolean;
  is_today: boolean;
  is_available: boolean; // unlocked AND published with content
  photo_url: string | null;
  thumbnail_url: string | null;
  variants?: SignedImageVariantsMap | null;
  photo_title: string | null;
  message: string | null;
  caption: string | null;
  published_at: string | null;
}

export interface PublicCalendarResponse {
  requires_access: boolean;
  access_mode: AccessMode;
  public_calendar_enabled: boolean;
  server_today: string;
  timezone: string;
  access_reason?: string;
  calendar: {
    id?: string;
    baby_name: string;
    calendar_title: string;
    calendar_year: number;
    start_date: string;
    end_date: string;
    timezone: string;
    total_days: number;
    hero_title: string;
    hero_subtitle: string;
    countdown_visible: boolean;
    music_enabled: boolean;
    snow_enabled: boolean;
  };
  theme?: CalendarThemeConfig;
  days: PublicCalendarDay[];
}

export interface DashboardStats {
  totalDays: number;
  uploadedPhotos: number;
  publishedDays: number;
  scheduledDays: number;
  draftDays: number;
  emptyDays: number;
  completionPercent: number;
  invitedMembersCount: number;
  acceptedInvitationsCount: number;
  activeMembersCount: number;
  storageBackend: 'supabase' | 'local';
}

export interface FamilyInvitationRecord {
  id: string;
  resource_type?: ResourceType;
  calendar_id?: string | null;
  memory_wall_id?: string | null;
  resource_title?: string;
  invited_role?: 'viewer' | 'editor';
  invited_name: string;
  invited_email: string;
  token_prefix: string;
  status: InvitationStatus;
  expires_at: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  max_uses: number | null;
  use_count: number;
  last_used_at: string | null;
  created_at: string;
}

export interface InvitationPreviewResponse {
  valid: boolean;
  reason: 'valid' | 'invalid' | 'expired' | 'revoked' | 'exhausted';
  resource_type?: ResourceType;
  resource_id?: string;
  resource_title?: string;
  invited_role?: 'viewer' | 'editor';
  invited_name: string;
  calendar_title: string;
  memory_wall_title?: string;
  baby_name: string;
  calendar_year: number;
  expires_at: string | null;
  max_uses?: number | null;
  is_unlimited?: boolean;
}

export interface CalendarMemberRecord {
  id: string;
  calendar_id: string;
  user_id: string | null;
  invitation_id: string | null;
  member_name: string;
  member_email: string;
  account_name?: string | null;
  role: UserRole;
  resource_role?: ResourceRole;
  can_edit_content?: boolean;
  can_customize_theme?: boolean;
  access_status: MemberAccessStatus;
  last_access_at: string | null;
  revoked_at: string | null;
  created_at: string;
  invitation_prefix?: string | null;
  invitation_status?: InvitationStatus | null;
}

export interface ActivityLogRecord {
  id: string;
  user_id: string | null;
  calendar_id: string | null;
  memory_wall_id?: string | null;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  hasAuthCookie?: boolean;
  hasFamilyAccess: boolean;
  needsSetup: boolean;
  supabaseConfigured: boolean;
  user: UserProfile | null;
  authError?: string;
}

// -----------------------------------------------------------------------------
// Global Appearance & Brand Studio Types (strictly isolated from calendar_settings)
// -----------------------------------------------------------------------------
export type GlobalThemeId = 'ruby-christmas' | 'nordic-festive' | 'candy-christmas';

export interface GlobalColorTokens {
  primary: string;
  secondary: string;
  accent: string;
  highlight: string;
  christmasGreen: string;
  background: string;
  surface: string;
  text: string;
  muted: string;
  border: string;
  success: string;
  warning: string;
  error: string;
}

export interface GlobalTypographySettings {
  headingFont: FontChoice;
  bodyFont: FontChoice;
}

export type GlobalButtonRadius = 'none' | 'sm' | 'md' | 'lg' | 'full';
export type GlobalCardRadius = 'none' | 'md' | 'lg' | 'xl';
export type GlobalBorderStyle = 'subtle' | 'crisp' | 'bold';
export type GlobalShadowIntensity = 'none' | 'soft' | 'elevated';
export type GlobalButtonStyle = 'solid' | 'soft' | 'outline';
export type GlobalInterfaceDensity = 'compact' | 'comfortable' | 'spacious';

export interface GlobalInterfaceSettings {
  buttonRadius: GlobalButtonRadius;
  cardRadius: GlobalCardRadius;
  borderStyle: GlobalBorderStyle;
  shadowIntensity: GlobalShadowIntensity;
  buttonStyle: GlobalButtonStyle;
  density: GlobalInterfaceDensity;
}

export interface GlobalAppearanceConfig {
  id?: string;
  active_theme_id: GlobalThemeId;
  custom_color_tokens: GlobalColorTokens;
  typography_settings: GlobalTypographySettings;
  interface_settings: GlobalInterfaceSettings;
  updated_by?: string | null;
  updated_at?: string;
}

export interface GlobalAppearanceHistoryRecord {
  id: string;
  previous_theme_id: GlobalThemeId | null;
  new_theme_id: GlobalThemeId;
  previous_snapshot: GlobalAppearanceConfig;
  new_snapshot: GlobalAppearanceConfig;
  changed_by: string | null;
  changed_by_email?: string | null;
  changed_at: string;
}

// -----------------------------------------------------------------------------
// Standalone Memory Walls & Multi-Tenant Personal Workspace Types
// -----------------------------------------------------------------------------
export interface MemoryWallEntryRecord {
  id: string;
  memory_wall_id: string;
  author_user_id: string | null;
  author_name?: string | null;
  title: string;
  caption: string;
  description: string;
  entry_date: string; // YYYY-MM-DD
  storage_path: string | null;
  thumbnail_path: string | null;
  file_hash: string | null;
  photo_url: string | null;
  thumbnail_url: string | null;
  sort_order?: number;
  created_at: string;
  updated_at: string;
}

export interface MemoryWallMemberRecord {
  id: string;
  memory_wall_id: string;
  user_id: string | null;
  invitation_id: string | null;
  member_name: string;
  member_email: string;
  account_name?: string | null;
  resource_role: ResourceRole;
  can_upload_photos: boolean;
  can_customize_theme: boolean;
  access_status: MemberAccessStatus;
  last_access_at: string | null;
  revoked_at: string | null;
  created_at: string;
  invitation_prefix?: string | null;
  invitation_status?: InvitationStatus | null;
}

export interface MemoryWallRecord {
  id: string;
  owner_user_id: string | null;
  owner_name?: string;
  title: string;
  description: string;
  theme_id: ThemeId;
  layout_style: MemoryWallLayout;
  background_type: BackgroundType;
  background_preset_id: string | null;
  use_same_background_on_mobile: boolean;
  background_color: string;
  gradient_settings: GradientSettings;
  background_position: BackgroundPositionSettings;
  background_overlay: BackgroundOverlaySettings;
  background_effects: BackgroundEffectsSettings;
  typography_settings: TypographySettings;
  tile_settings: TileSettings;
  custom_design_settings: CustomDesignSettings;
  background_image_url?: string | null;
  background_fallback_url?: string | null;
  background_mobile_variant_url?: string | null;
  mobile_background_image_url?: string | null;
  mobile_background_fallback_url?: string | null;
  has_desktop_image?: boolean;
  has_mobile_image?: boolean;
  access_mode: AccessMode;
  public_wall_enabled: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemoryWallSummary {
  id: string;
  owner_user_id: string | null;
  owner_name?: string;
  title: string;
  description: string;
  theme_id: ThemeId;
  layout_style: MemoryWallLayout;
  access_mode: AccessMode;
  cover_url?: string | null;
  entries_count: number;
  shared_members_count: number;
  sharing_status: 'private' | 'shared' | 'public';
  is_owner: boolean;
  resource_role: ResourceRole;
  can_edit_content?: boolean;
  can_upload_photos: boolean;
  can_customize_theme: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemoryWallDetailResponse {
  requires_access: boolean;
  access_mode: AccessMode;
  access_reason?: string;
  wall: MemoryWallRecord;
  entries: MemoryWallEntryRecord[];
  resource_role: ResourceRole | null;
  can_edit_content: boolean;
  can_upload_photos: boolean;
  can_customize_theme: boolean;
}

export interface WorkspaceOverviewResponse {
  user?: UserProfile;
  ownedCalendars: CalendarSummary[];
  sharedCalendars: CalendarSummary[];
  ownedMemoryWalls: MemoryWallSummary[];
  sharedMemoryWalls: MemoryWallSummary[];
  recentActivity: ActivityLogRecord[];
  storageBackend: 'supabase' | 'local';
  counts?: {
    ownedCalendars: number;
    sharedCalendars: number;
    ownedMemoryWalls: number;
    sharedMemoryWalls: number;
    totalPhotos: number;
  };
}


