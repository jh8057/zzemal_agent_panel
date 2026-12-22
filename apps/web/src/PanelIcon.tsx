/** Line icons a button may name in panel.config.json (`"icon": "moon"`). */
const ICONS: Record<string, string> = {
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  code: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 4l-4 16',
  terminal: 'M3 4h18v16H3zM7 9l3 3-3 3M13 15h4',
  note: 'M5 3h10l4 4v14H5zM15 3v4h4M9 12h6M9 16h6',
  spark: 'M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4',
  branch: 'M6 8v8M6 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 21a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 10a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 10c0 4-6 3-11 6',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18',
  power: 'M12 3v9M6.5 6.5a8 8 0 1 0 11 0',
  calendar: 'M4 5h16v15H4zM4 10h16M8 3v4M16 3v4',
  gem: 'M12 2l7 6-3 13H8L5 8zM5 8h14M12 2l-3 6 3 13 3-13z',
};

/** A named line icon, or the text itself (an emoji) when the name is not known. */
export function PanelIcon({ icon }: { icon: string }) {
  const path = Object.hasOwn(ICONS, icon) ? ICONS[icon] : undefined;
  return (
    <span className="panel-icon" aria-hidden="true">
      {path ? (
        <svg viewBox="0 0 24 24">
          <path d={path} />
        </svg>
      ) : (
        icon
      )}
    </span>
  );
}
