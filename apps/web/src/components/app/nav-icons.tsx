import type { ReactNode } from "react";

function NavIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const ProjectsIcon = () => (
  <NavIcon>
    <rect x="4" y="4" width="7" height="7" rx="2.2" />
    <rect x="13" y="4" width="7" height="7" rx="2.2" />
    <rect x="4" y="13" width="7" height="7" rx="2.2" />
    <path d="M14 16.5h5M16.5 14v5" />
  </NavIcon>
);

export const StringsIcon = () => (
  <NavIcon>
    <path d="M5 7h10M5 12h14M5 17h7" />
  </NavIcon>
);

export const PlanIcon = () => (
  <NavIcon>
    <rect x="3.5" y="6" width="17" height="12" rx="3" />
    <path d="M3.5 10.5h17M7.5 14.5h3" />
  </NavIcon>
);

export const ActivityIcon = () => (
  <NavIcon>
    <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v3.6h3.6M12 8v4.2l2.8 1.8" />
  </NavIcon>
);

export const ChecksIcon = () => (
  <NavIcon>
    <path d="M12 3.5 5 6v6c0 4.2 2.9 7.2 7 8.5 4.1-1.3 7-4.3 7-8.5V6ZM8.8 12l2.3 2.3 4.2-4.4" />
  </NavIcon>
);

export const OverviewIcon = () => (
  <NavIcon>
    <path d="M6 19v-6M12 19V5M18 19v-9" />
  </NavIcon>
);

export const GlossaryIcon = () => (
  <NavIcon>
    <path d="M12 7c-2-1.6-4.5-2-8-2v12.5c3.5 0 6 .4 8 2 2-1.6 4.5-2 8-2V5c-3.5 0-6 .4-8 2ZM12 7v12.5" />
  </NavIcon>
);

export const FilesIcon = () => (
  <NavIcon>
    <path d="M14 4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8ZM12 16.5v-5.5M9.7 13l2.3-2.2 2.3 2.2" />
  </NavIcon>
);

export const PublishingIcon = () => (
  <NavIcon>
    <circle cx="12" cy="12" r="8" />
    <path d="M4 12h16M12 4c2.6 2.3 3.6 5 3.6 8s-1 5.7-3.6 8c-2.6-2.3-3.6-5-3.6-8s1-5.7 3.6-8Z" />
  </NavIcon>
);

export const SettingsIcon = () => (
  <NavIcon>
    <path d="M4 8h9M19 8h1M4 16h1M11 16h9" />
    <circle cx="16" cy="8" r="2.8" />
    <circle cx="8" cy="16" r="2.8" />
  </NavIcon>
);

export const TeamIcon = () => (
  <NavIcon>
    <circle cx="9" cy="8.5" r="3.5" />
    <path d="M3 19c.5-3.2 2.8-5 6-5s5.5 1.8 6 5M16 5.5a3.3 3.3 0 0 1 0 6.2M18 14.5c1.7.8 2.7 2.3 3 4.5" />
  </NavIcon>
);

export const StatusIcon = () => (
  <NavIcon>
    <path d="M3 12h4l2.5-6 5 12 2.5-6h4" />
  </NavIcon>
);

export const BellIcon = () => (
  <NavIcon>
    <path d="M6 10a6 6 0 0 1 12 0c0 4.5 2 6 2 6H4s2-1.5 2-6ZM10 19.5a2.2 2.2 0 0 0 4 0" />
  </NavIcon>
);

export const SunIcon = () => (
  <NavIcon>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1" />
  </NavIcon>
);

export const MoonIcon = () => (
  <NavIcon>
    <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
  </NavIcon>
);
