import type { ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { IconGripVertical, IconRotate } from '@tabler/icons-react';
import { Button, Checkbox, Modal, Select } from '../common';
import { DEFAULT_SIDEBAR_PREFS, type SidebarPrefs } from './sidebarPrefs';
import './SidebarCustomiseModal.css';

export type CustomisableTab = {
  id: string;
  name: string;
  icon: ReactNode;
};

const LIMIT_OPTIONS = [
  { value: '2', label: '2 items' },
  { value: '4', label: '4 items' },
  { value: '6', label: '6 items' },
  { value: '8', label: '8 items' },
];

type SortableTabRowProps = {
  tab: CustomisableTab;
  isVisible: boolean;
  isOnlyVisible: boolean;
  onToggleVisibility: (tabId: string) => void;
};

function SortableTabRow({ tab, isVisible, isOnlyVisible, onToggleVisibility }: SortableTabRowProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: tab.id });

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
      }}
      className={`sidebar-customise__row${isVisible ? '' : ' is-hidden'}${isDragging ? ' is-dragging' : ''}`}
    >
      <div className="sidebar-customise__rowLeft">
        <button
          type="button"
          ref={setActivatorNodeRef}
          className="sidebar-customise__dragHandle"
          aria-label={`Drag to reorder ${tab.name}`}
          {...attributes}
          {...listeners}
        >
          <IconGripVertical aria-hidden="true" size={16} strokeWidth={1.5} />
        </button>
        <Checkbox
          checked={isVisible}
          disabled={isOnlyVisible}
          onChange={() => onToggleVisibility(tab.id)}
          aria-label={`Show ${tab.name} in sidebar`}
        />
        <span className="sidebar-customise__icon" aria-hidden="true">{tab.icon}</span>
        <span className="sidebar-customise__name">{tab.name}</span>
      </div>
    </li>
  );
}

type Props = {
  isOpen: boolean;
  onClose: () => void;
  tabs: CustomisableTab[];
  prefs: SidebarPrefs;
  onChange: (next: SidebarPrefs) => void;
};

export function SidebarCustomiseModal({ isOpen, onClose, tabs, prefs, onChange }: Props) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const orderedTabs = prefs.tabOrder
    .map((id) => tabs.find((tab) => tab.id === id))
    .filter((tab): tab is CustomisableTab => Boolean(tab));

  const visibleCount = orderedTabs.filter((tab) => !prefs.hiddenTabs.includes(tab.id)).length;

  const toggleTabVisibility = (tabId: string) => {
    const isHidden = prefs.hiddenTabs.includes(tabId);
    if (!isHidden && visibleCount <= 1) return;
    const hiddenTabs = isHidden
      ? prefs.hiddenTabs.filter((id) => id !== tabId)
      : [...prefs.hiddenTabs, tabId];
    onChange({ ...prefs, hiddenTabs });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = prefs.tabOrder.indexOf(String(active.id));
    const newIndex = prefs.tabOrder.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;

    onChange({
      ...prefs,
      tabOrder: arrayMove(prefs.tabOrder, oldIndex, newIndex),
    });
  };

  const handleReset = () => {
    onChange({
      ...DEFAULT_SIDEBAR_PREFS,
      tabOrder: [...DEFAULT_SIDEBAR_PREFS.tabOrder],
      hiddenTabs: [],
    });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Customise sidebar" size="md">
      <div className="sidebar-customise">
        <section className="sidebar-customise__section">
          <div className="sidebar-customise__sectionHead">
            <h3>Navigation</h3>
            <span className="sidebar-customise__meta">{visibleCount}/{orderedTabs.length} visible</span>
          </div>
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={orderedTabs.map((tab) => tab.id)}
              strategy={verticalListSortingStrategy}
            >
              <ul className="sidebar-customise__list">
                {orderedTabs.map((tab) => {
                  const isVisible = !prefs.hiddenTabs.includes(tab.id);
                  const isOnlyVisible = isVisible && visibleCount <= 1;
                  return (
                    <SortableTabRow
                      key={tab.id}
                      tab={tab}
                      isVisible={isVisible}
                      isOnlyVisible={isOnlyVisible}
                      onToggleVisibility={toggleTabVisibility}
                    />
                  );
                })}
              </ul>
            </SortableContext>
          </DndContext>
        </section>

        <section className="sidebar-customise__section">
          <div className="sidebar-customise__sectionHead">
            <h3>Recent activity</h3>
          </div>
          <div className="sidebar-customise__recentCard">
            <div className="sidebar-customise__recentToggle">
              <Checkbox
                label="Show recent activity in sidebar"
                checked={prefs.showRecentActivity}
                onChange={(e) => onChange({ ...prefs, showRecentActivity: e.target.checked })}
              />
            </div>

            {prefs.showRecentActivity && (
              <div className="sidebar-customise__recentOptions">
                <div className="sidebar-customise__recentRow">
                  <Checkbox
                    label="Recent devices"
                    checked={prefs.showRecentDevices}
                    onChange={(e) => onChange({ ...prefs, showRecentDevices: e.target.checked })}
                  />
                  <div className="sidebar-customise__limitSelect">
                    <Select
                      aria-label="Maximum recent devices"
                      value={String(prefs.recentDevicesLimit)}
                      disabled={!prefs.showRecentDevices}
                      onChange={(e) => onChange({ ...prefs, recentDevicesLimit: Number(e.target.value) })}
                      options={LIMIT_OPTIONS}
                    />
                  </div>
                </div>

                <div className="sidebar-customise__recentRow">
                  <Checkbox
                    label="Recent chats"
                    checked={prefs.showRecentChats}
                    onChange={(e) => onChange({ ...prefs, showRecentChats: e.target.checked })}
                  />
                  <div className="sidebar-customise__limitSelect">
                    <Select
                      aria-label="Maximum recent chats"
                      value={String(prefs.recentChatsLimit)}
                      disabled={!prefs.showRecentChats}
                      onChange={(e) => onChange({ ...prefs, recentChatsLimit: Number(e.target.value) })}
                      options={LIMIT_OPTIONS}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>

        <div className="sidebar-customise__footer">
          <Button variant="secondary" onClick={handleReset}>
            <IconRotate size={16} strokeWidth={1.5} />
            Reset to defaults
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Modal>
  );
}
