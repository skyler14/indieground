import { createPortal } from "react-dom";
import { Check, ChevronRight } from "lucide-react";
import type { ButtonHTMLAttributes, CSSProperties, ReactNode, RefObject } from "react";

interface AppContextMenuProps {
  children: ReactNode;
  className?: string;
  maxHeight?: number;
  menuRef?: RefObject<HTMLDivElement | null>;
  scrollable?: boolean;
  width?: number;
  x: number;
  y: number;
}

const VIEWPORT_GUTTER = 12;

export const AppContextMenu = ({
  children,
  className = "",
  maxHeight = 480,
  menuRef,
  scrollable = false,
  width = 260,
  x,
  y,
}: AppContextMenuProps) => {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return null;
  }

  const availableHeight = Math.max(160, window.innerHeight - VIEWPORT_GUTTER * 2);
  const resolvedMaxHeight = Math.min(maxHeight, availableHeight);
  const left = Math.max(VIEWPORT_GUTTER, Math.min(x, window.innerWidth - width - VIEWPORT_GUTTER));
  const style: CSSProperties = {
    left,
    maxHeight: resolvedMaxHeight,
    top: Math.max(VIEWPORT_GUTTER, Math.min(y, window.innerHeight - resolvedMaxHeight - VIEWPORT_GUTTER)),
    width,
  };

  return createPortal(
    <div
      ref={menuRef}
      className={`app-context-menu ${scrollable ? "app-context-menu-scrollable" : ""} ${className}`.trim()}
      data-submenu-align={left + width + 242 > window.innerWidth ? "left" : "right"}
      role="menu"
      style={style}
    >
      {children}
    </div>,
    document.body,
  );
};

export const AppContextMenuLabel = ({ children }: { children: ReactNode }) => (
  <div className="app-context-menu-label">{children}</div>
);

interface AppContextMenuItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  checked?: boolean;
  destructive?: boolean;
  icon?: ReactNode;
  trailing?: ReactNode;
}

export const AppContextMenuItem = ({
  checked,
  children,
  className = "",
  destructive = false,
  icon,
  trailing,
  ...props
}: AppContextMenuItemProps) => (
  <button
    {...props}
    aria-checked={checked === undefined ? undefined : checked}
    className={`app-context-menu-item ${destructive ? "app-context-menu-item-destructive" : ""} ${className}`.trim()}
    role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
    type="button"
  >
    {checked === undefined ? (
      icon ? <span className="app-context-menu-item-icon">{icon}</span> : null
    ) : (
      <span className="app-context-menu-item-check">{checked ? <Check size={14} /> : null}</span>
    )}
    <span className="app-context-menu-item-label">{children}</span>
    {trailing ? <span className="app-context-menu-item-trailing">{trailing}</span> : null}
  </button>
);

export const AppContextMenuSeparator = () => <div className="app-context-menu-separator" role="separator" />;

interface AppContextSubmenuProps {
  children: ReactNode;
  icon?: ReactNode;
  label: ReactNode;
  width?: number;
}

export const AppContextSubmenu = ({ children, icon, label, width = 230 }: AppContextSubmenuProps) => (
  <div aria-haspopup="menu" className="app-context-menu-submenu-trigger" role="menuitem" tabIndex={0}>
    <span className="app-context-menu-submenu-label">
      {icon ? <span className="app-context-menu-item-icon">{icon}</span> : null}
      <span>{label}</span>
    </span>
    <ChevronRight size={14} />
    <div className="app-context-menu app-context-menu-submenu" role="menu" style={{ width }}>
      {children}
    </div>
  </div>
);
