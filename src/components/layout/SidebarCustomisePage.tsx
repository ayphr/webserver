import { useDraggable, useDroppable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { IconDatabase, IconGripVertical, IconMessage, IconPlus, IconRotate, IconX } from '@tabler/icons-react';
import { Button, Select } from '../common';
import { DEFAULT_SIDEBAR_PREFS, type SidebarPrefs, type SidebarRecentWidgetId } from './sidebarPrefs';
import { sidebarIconFor, type SidebarTabItem } from './sidebarTabs';
import './SidebarCustomisePage.css';

const LIMIT_OPTIONS = [
  { value: '2', label: '2 items' },
  { value: '4', label: '4 items' },
  { value: '6', label: '6 items' },
  { value: '8', label: '8 items' },
];

type DraggableStoreItemProps = {
  id: string;
  icon: React.ReactNode;
  title: string;
  description?: string;
  onAdd: () => void;
};

function DraggableStoreItem({ id, icon, title, description, onAdd }: DraggableStoreItemProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform) }}
      className={`sidebar-store__card${isDragging ? ' is-dragging' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="sidebar-store__dragHandle"
        aria-label={`Drag ${title} onto sidebar`}
        {...attributes}
        {...listeners}
      >
        <IconGripVertical aria-hidden="true" size={16} strokeWidth={1.5} />
      </button>
      <span className="sidebar-store__icon" aria-hidden="true">{icon}</span>
      <div className="sidebar-store__text">
        <span className="sidebar-store__name">{title}</span>
        {description && <span className="sidebar-store__desc">{description}</span>}
      </div>
      <Button variant="secondary" onClick={onAdd}>
        <IconPlus size={16} strokeWidth={1.5} />
        Add
      </Button>
    </div>
  );
}

type Props = {
  availableTabs: SidebarTabItem[];
  prefs: SidebarPrefs;
  onChange: (next: SidebarPrefs) => void;
  onDone: () => void;
};

export function SidebarCustomisePage({ availableTabs, prefs, onChange, onDone }: Props) {
  const { setNodeRef: setStoreDropRef, isOver: isOverStore } = useDroppable({ id: 'widget-store' });

  const hiddenTabs = availableTabs.filter((tab) => prefs.hiddenTabs.includes(tab.id));
  const visibleTabsCount = availableTabs.length - hiddenTabs.length;

  const addTabToSidebar = (tabId: string) => {
    const nextOrder = prefs.tabOrder.includes(tabId) ? prefs.tabOrder : [...prefs.tabOrder, tabId];
    onChange({
      ...prefs,
      tabOrder: nextOrder,
      hiddenTabs: prefs.hiddenTabs.filter((id) => id !== tabId),
    });
  };

  const toggleWidget = (widget: SidebarRecentWidgetId, enabled: boolean) => {
    if (widget === 'devices') {
      onChange({
        ...prefs,
        showRecentActivity: true,
        showRecentDevices: enabled,
      });
    } else {
      onChange({
        ...prefs,
        showRecentActivity: true,
        showRecentChats: enabled,
      });
    }
  };

  const handleReset = () => {
    onChange({
      ...DEFAULT_SIDEBAR_PREFS,
      tabOrder: [...DEFAULT_SIDEBAR_PREFS.tabOrder],
      hiddenTabs: [],
      recentOrder: [...DEFAULT_SIDEBAR_PREFS.recentOrder],
    });
  };

  const devicesOnSidebar = prefs.showRecentActivity && prefs.showRecentDevices;
  const chatsOnSidebar = prefs.showRecentActivity && prefs.showRecentChats;

  return (
    <section
      ref={setStoreDropRef}
      className={`sidebar-customise-page${isOverStore ? ' is-drop-target' : ''}`}
      aria-label="Customise sidebar"
    >
      <header className="sidebar-customise-page__header">
        <div className="sidebar-customise-page__headerText">
          <h1>Customise sidebar</h1>
          <p>
            Drag items onto the sidebar to add them, reorder directly on the sidebar, or drag items back here to remove them
          </p>
        </div>
        <div className="sidebar-customise-page__headerActions">
          <Button variant="secondary" onClick={handleReset}>
            <IconRotate size={16} strokeWidth={1.5} />
            Reset to defaults
          </Button>
          <Button variant="primary" onClick={onDone}>
            Done
          </Button>
        </div>
      </header>

      <div className="sidebar-customise-page__sections">
        <section className="sidebar-customise-page__section">
          <div className="sidebar-customise-page__sectionHead">
            <h2>Navigation tabs</h2>
            <span className="sidebar-customise-page__meta">
              {visibleTabsCount}/{availableTabs.length} on sidebar
            </span>
          </div>

          {hiddenTabs.length === 0 ? (
            <div className="sidebar-customise-page__empty">
              All navigation tabs are on the sidebar. Drag a tab here from the sidebar to hide it.
            </div>
          ) : (
            <div className="sidebar-store__grid">
              {hiddenTabs.map((tab) => (
                <DraggableStoreItem
                  key={tab.id}
                  id={`store-tab:${tab.id}`}
                  icon={sidebarIconFor(tab.id)}
                  title={tab.name}
                  onAdd={() => addTabToSidebar(tab.id)}
                />
              ))}
            </div>
          )}
        </section>

        <section className="sidebar-customise-page__section">
          <div className="sidebar-customise-page__sectionHead">
            <h2>Activity widgets</h2>
            <span className="sidebar-customise-page__meta">
              {(devicesOnSidebar ? 1 : 0) + (chatsOnSidebar ? 1 : 0)}/2 on sidebar
            </span>
          </div>

          <div className="sidebar-store__widgets">
            {devicesOnSidebar ? (
              <div className="sidebar-store__activeWidget">
                <div className="sidebar-store__activeLeft">
                  <span className="sidebar-store__icon" aria-hidden="true">
                    <IconDatabase size={16} strokeWidth={1.5} />
                  </span>
                  <div className="sidebar-store__text">
                    <span className="sidebar-store__name">Devices</span>
                    <span className="sidebar-store__desc">Recently active sensors on the sidebar</span>
                  </div>
                </div>
                <div className="sidebar-store__activeControls">
                  <Select
                    aria-label="Maximum recent devices"
                    value={String(prefs.recentDevicesLimit)}
                    onChange={(e) => onChange({ ...prefs, recentDevicesLimit: Number(e.target.value) })}
                    options={LIMIT_OPTIONS}
                  />
                  <Button variant="secondary" onClick={() => toggleWidget('devices', false)}>
                    <IconX size={16} strokeWidth={1.5} />
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <DraggableStoreItem
                id="store-widget:devices"
                icon={<IconDatabase size={16} strokeWidth={1.5} />}
                title="Devices"
                description="Recently active sensors with live readings"
                onAdd={() => toggleWidget('devices', true)}
              />
            )}

            {chatsOnSidebar ? (
              <div className="sidebar-store__activeWidget">
                <div className="sidebar-store__activeLeft">
                  <span className="sidebar-store__icon" aria-hidden="true">
                    <IconMessage size={16} strokeWidth={1.5} />
                  </span>
                  <div className="sidebar-store__text">
                    <span className="sidebar-store__name">Chats</span>
                    <span className="sidebar-store__desc">Recent Iris conversations on the sidebar</span>
                  </div>
                </div>
                <div className="sidebar-store__activeControls">
                  <Select
                    aria-label="Maximum recent chats"
                    value={String(prefs.recentChatsLimit)}
                    onChange={(e) => onChange({ ...prefs, recentChatsLimit: Number(e.target.value) })}
                    options={LIMIT_OPTIONS}
                  />
                  <Button variant="secondary" onClick={() => toggleWidget('chats', false)}>
                    <IconX size={16} strokeWidth={1.5} />
                    Remove
                  </Button>
                </div>
              </div>
            ) : (
              <DraggableStoreItem
                id="store-widget:chats"
                icon={<IconMessage size={16} strokeWidth={1.5} />}
                title="Chats"
                description="Recent Iris conversations"
                onAdd={() => toggleWidget('chats', true)}
              />
            )}
          </div>
        </section>
      </div>
    </section>
  );
}
