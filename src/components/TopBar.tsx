import { useState } from 'react';
import { Menu, X } from 'lucide-react';

export type AppSection =
  | 'landing'
  | 'dashboard'
  | 'studio'
  | 'templates'
  | 'library'
  | 'projects'
  | 'plan'
  | 'scan'
  | 'photo'
  | 'moodboard'
  | 'preferences';

interface TopBarProps {
  activeSection: AppSection;
  onNavigate: (section: AppSection) => void;
  onNewProject: () => void;
}

const NAV_ITEMS: { id: AppSection; label: string }[] = [
  { id: 'landing', label: 'Home' },
  { id: 'studio', label: 'Studio' },
  { id: 'photo', label: 'Photo to 3D' },
  { id: 'moodboard', label: 'Moodboard' },
  { id: 'templates', label: 'Templates' },
  { id: 'library', label: 'Library' },
  { id: 'projects', label: 'Projects' },
  { id: 'plan', label: 'Plan' },
];

export function TopBar({ activeSection, onNavigate, onNewProject }: TopBarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (id: AppSection) => {
    setMobileOpen(false);
    onNavigate(id);
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-[#E0DAD0] bg-[#F6F4F0]/95 dark:border-[#322F29] dark:bg-[#131311]/95">
      <div className="mx-auto flex h-full max-w-[1440px] items-center justify-between gap-8 px-5 sm:px-8">
        {/* Zone 1: Persistent wordmark returning to the main landing page */}
        <button
          type="button"
          onClick={() => handleNav('landing')}
          title="Return to GRUHABUDDY Home"
          aria-label="GRUHABUDDY — Return to Home"
          className="font-display text-2xl font-semibold tracking-[0.06em] text-[#1C1B19] dark:text-[#F2EFE9] whitespace-nowrap shrink-0 cursor-pointer"
        >
          GRUHABUDDY
        </button>

        {/* Zone 2: 5 concise single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-[#5F5B53] dark:text-[#A6A096]"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-[#1C1B19] dark:text-[#F2EFE9]'
                    : 'hover:text-[#1C1B19] dark:hover:text-[#F2EFE9]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-0.5 h-px bg-[#565A42] dark:bg-[#B59C7A]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action (+ mobile menu toggle) */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onNewProject}
            className="hidden sm:inline-flex items-center justify-center rounded-sm bg-[#1C1B19] px-4 py-2 text-xs font-medium text-[#F6F4F0] transition-colors hover:bg-[#565A42] dark:bg-[#F2EFE9] dark:text-[#131311] dark:hover:bg-[#B59C7A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            New Project
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileOpen}
            className="inline-flex h-10 w-10 items-center justify-center rounded-sm text-[#1C1B19] dark:text-[#F2EFE9] md:hidden cursor-pointer"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Mobile navigation drawer */}
      {mobileOpen && (
        <div className="border-b border-[#E0DAD0] bg-[#F6F4F0] px-5 py-4 dark:border-[#322F29] dark:bg-[#131311] md:hidden">
          <nav aria-label="Mobile navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`min-h-[44px] rounded-sm px-3 text-left text-sm font-medium transition-colors ${
                  activeSection === item.id
                    ? 'bg-[#EFECE6] text-[#1C1B19] dark:bg-[#24221E] dark:text-[#F2EFE9]'
                    : 'text-[#5F5B53] dark:text-[#A6A096]'
                }`}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleNav('preferences')}
              className="min-h-[44px] rounded-sm px-3 text-left text-sm font-medium text-[#5F5B53] dark:text-[#A6A096]"
            >
              Preferences
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                onNewProject();
              }}
              className="mt-2 min-h-[44px] rounded-sm bg-[#1C1B19] px-4 text-sm font-medium text-[#F6F4F0] dark:bg-[#F2EFE9] dark:text-[#131311]"
            >
              New Project
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
