/**
 * The icons browsable by category in the picker. Search covers the whole outline set, not only these.
 * Neutral line icons only: no emoji faces or brand logos here.
 */
const CATEGORIES = {
  work: `suitcase desk calendar clock clipboard-check task-list presentation building wallet calendar-check
    calendar-plus timer hourglass time-zone paste-clipboard check-circle check-square double-check triangle-flag
    trophy medal medal-1st strategy rocket light-bulb gift megaphone industry hammer`,
  analytics: `graph-up stats-report candlestick-chart stats-up-square reports table dashboard activity sigma-function
    graph-down stats-down-square stat-up stat-down percentage leaderboard leaderboard-star report-columns
    table-rows table-2-columns dashboard-dots dashboard-speed percentage-circle priority-high priority-medium
    priority-up priority-down math-book calculator axes sine-wave okrs`,
  code: `code terminal git-branch git-commit cpu database server bug code-brackets code-brackets-square git-merge
    git-pull-request git-fork git-compare repository database-search database-settings database-check
    database-stats database-backup database-script server-connection terminal-tag input-output input-field
    hard-drive cloud-square package packages cube puzzle component developer qr-code laptop-dev-mode`,
  documents: `page open-book book-stack folder archive notes edit-pencil journal-page attachment empty-page multiple-pages
    page-edit page-search page-star page-plus folder-plus folder-settings folder-warning book bookmark-book
    favourite-book journal edit submit-document file-not-found doc-magnifying-glass doc-star numbered-list-left
    list align-left text text-box quote translate copy printer scissor erase floppy-disk learning`,
  communications: `chat-bubble message-text mail send-diagonal phone globe share-android at-sign rss-feed chat-bubble-empty
    chat-bubble-question chat-bubble-check chat-bubble-warning chat-bubble-translate chat-lines multi-bubble
    message message-alert quote-message mail-open mail-in mail-out send send-mail reply forward-message
    phone-income phone-outcome phone-plus phone-paused phone-disabled phone-xmark headset headset-help
    headset-warning bell bell-notification bell-off app-notification microphone voice voice-circle language
    internet link antenna antenna-signal podcast video-camera`,
  security: `shield shield-check lock key eye fingerprint privacy-policy badge-check warning-triangle shield-alert
    shield-xmark shield-question shield-search shield-eye shield-broken health-shield historic-shield
    lock-square lock-slash key-plus password-check password-cursor password-xmark security-pass face-id
    iris-scan fingerprint-scan fingerprint-circle eye-closed card-lock card-shield safe safe-open pc-firewall
    pc-check secure-window book-lock package-lock private-wifi warning-circle warning-hexagon prohibition
    user-badge-check home-secure`,
  tools: `wrench settings filter search compass flash sparks magic-wand settings-profiles tools control-slider
    filter-list filter-alt sort sort-down sort-up refresh refresh-double system-restart undo redo zoom-in
    zoom-out ruler ruler-combine magnet scissor-alt precision-tool dimmer-switch switch-on switch-off
    plus-circle minus-circle xmark-circle info-circle help-circle download upload import trash bin cut spark
    three-stars search-engine`,
  organization: `group user community network kanban-board box grid-plus pin bookmark user-circle user-square user-plus
    user-xmark user-star user-crown user-love user-scan user-bag user-cart profile-circle female male view-grid
    view-columns-3 view-structure-down view-structure-up network-left network-right label hashtag star pin-slash
    box-iso cube-dots list-select menu shortcut-square layout-left sidebar-expand neighbourhood
    accessibility`,
  design: `design-pencil design-nib palette color-picker color-wheel color-filter fill-color frame frame-select crop
    ruler-arrows ellipse-3d square-dashed circle square triangle hexagon pentagon octagon rhombus sphere
    cylinder perspective-view select-window selective-tool cursor-pointer align-center align-justify align-right
    italic bold underline strikethrough type text-size collage-frame media-image style-border mask-square union
    intersect exclude substract keyframes ease-in-out path-arrow`,
  finance: `cash coins credit-card credit-cards piggy-bank bank dollar-circle euro pound yen money-square hand-cash
    hand-card hand-contactless contactless receive-dollars send-dollars coins-swap lot-of-cash cart cart-plus
    simple-cart shopping-bag shopping-bag-check shop shop-window shop-four-tiles percentage-square barcode
    scan-barcode delivery delivery-truck card-wallet donate bitcoin-circle`,
  media: `media-video camera music-note music-double-note sound-high sound-low sound-off play pause skip-next
    skip-prev rewind forward repeat shuffle playlist album compact-disc movie tv modern-tv gamepad
    media-image-list media-image-folder media-video-list media-video-folder media-image-plus screenshot
    closed-captions-tag hd hdr video-projector radius cinema-old lens flare`,
  devices: `laptop computer smartphone-device pc-mouse mouse-scroll-wheel usb wifi wifi-off bluetooth battery-full
    battery-75 battery-charging plug-type-c ev-plug electronics-chip cloud cloud-sync cloud-upload
    cloud-download drone wristwatch pen-tablet multi-window app-window web-window window-tabs
    gps lamp air-conditioner fridge washing-machine dishwasher pc-warning`,
  travel: `map map-pin navigator position car bus train tram metro airplane bicycle motorcycle truck ev-charge
    ev-station gas parking maps-arrow maps-go-straight maps-turn-left maps-turn-right home home-alt house-rooms
    city hospital church garage sea-and-sun planet tunnel bridge-3d lifebelt tower hot-air-balloon sea-waves`,
  science: `graduation-cap atom flask round-flask test-tube vials microscope dna brain brain-research brain-electricity
    infinite light-bulb-on radiation ecology-book binocular weight rubik-cube dice-five hexagon-dice bishop rook`,
  health: `healthcare pharmacy-cross-circle heart cube-bandage glasses gym running walking cycling swimming yoga
    stretching treadmill basketball football soccer-ball tennis-ball bowling-ball golf boxing-glove
    skateboarding apple organic-food vegan soap wash cigarette-slash no-smoking-circle temperature-high droplet
    bathroom`,
  nature: `sun-light half-moon cloud-sunny rain heavy-rain snow snow-flake thunderstorm fog wind temperature-low
    temperature-up temperature-down dew-point leaf tree pine-tree flower farm soil watering-soil fish wolf
    jellyfish african-tree fire-flame bonfire umbrella energy-usage-window`,
  home: `home-simple home-user home-shield sofa bed balcony closet cellar drawer elevator pillow crib stroller
    coffee-cup cutlery glass-half pizza-slice bread-slice cookie chocolate ice-cream egg orange-slice
    birthday-cake bbq shirt hat handbag scarf sandals pants bed-ready`
} as const satisfies Record<string, string>

export type IconCategoryId = keyof typeof CATEGORIES

/** The icon standing for each category in the picker's filter. */
const CATEGORY_ICONS: Readonly<Record<IconCategoryId, string>> = {
  work: 'suitcase',
  analytics: 'graph-up',
  code: 'code',
  documents: 'page',
  communications: 'chat-bubble',
  security: 'shield',
  tools: 'wrench',
  organization: 'group',
  design: 'design-pencil',
  finance: 'coins',
  media: 'media-image',
  devices: 'laptop',
  travel: 'map-pin',
  science: 'flask',
  health: 'heart',
  nature: 'leaf',
  home: 'home'
}

export interface IconCategory {
  readonly id: IconCategoryId
  readonly labelKey: string
  readonly icon: string
  readonly slugs: readonly string[]
}

export const ICON_CATEGORIES: readonly IconCategory[] = (Object.keys(CATEGORIES) as IconCategoryId[]).map((id) => ({
  id,
  // i18n keys are listed in the locale files as `emoji_picker.categories.<id>`.
  labelKey: `emoji_picker.categories.${id}`,
  icon: CATEGORY_ICONS[id],
  slugs: CATEGORIES[id].trim().split(/\s+/)
}))
