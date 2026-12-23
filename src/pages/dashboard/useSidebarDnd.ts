import { useState } from 'react';
import {
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { arrayMove, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import type { SidebarPrefs, SidebarRecentWidgetId } from '../../components/layout/sidebarPrefs';
import type { SidebarTabItem } from '../../components/layout/sidebarTabs';

export function useSidebarDnd(
  sidebarPrefs: SidebarPrefs,
  updateSidebarPrefs: (next: SidebarPrefs) => void,
  availableSidebarTabs: SidebarTabItem[],
) {
  const [activeSidebarDragId, setActiveSidebarDragId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const emptySensors = useSensors();

  const onDragStart = (event: DragStartEvent) => {
    setActiveSidebarDragId(String(event.active.id));
  };

  const onDragEnd = (event: DragEndEvent) => {
    setActiveSidebarDragId(null);
    const { active, over } = event;
    if (!over) return;

    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;

    const visibleTabIds = sidebarPrefs.tabOrder.filter(
      (id) => availableSidebarTabs.some((t) => t.id === id) && !sidebarPrefs.hiddenTabs.includes(id),
    );

    if (activeId.startsWith('store-tab:')) {
      const tabId = activeId.slice('store-tab:'.length);
      if (overId !== 'sidebar-tabs' && !overId.startsWith('sidebar-tab:')) return;

      const nextHidden = sidebarPrefs.hiddenTabs.filter((id) => id !== tabId);
      let nextOrder = sidebarPrefs.tabOrder.filter((id) => id !== tabId);
      if (overId.startsWith('sidebar-tab:')) {
        const targetTabId = overId.slice('sidebar-tab:'.length);
        const targetIdx = nextOrder.indexOf(targetTabId);
        if (targetIdx >= 0) {
          nextOrder = [...nextOrder.slice(0, targetIdx), tabId, ...nextOrder.slice(targetIdx)];
        } else {
          nextOrder.push(tabId);
        }
      } else {
        nextOrder.push(tabId);
      }
      updateSidebarPrefs({ ...sidebarPrefs, tabOrder: nextOrder, hiddenTabs: nextHidden });
      return;
    }

    if (activeId.startsWith('sidebar-tab:')) {
      const tabId = activeId.slice('sidebar-tab:'.length);
      if (overId === 'widget-store') {
        if (visibleTabIds.length <= 1) return;
        if (!sidebarPrefs.hiddenTabs.includes(tabId)) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            hiddenTabs: [...sidebarPrefs.hiddenTabs, tabId],
          });
        }
        return;
      }
      if (overId.startsWith('sidebar-tab:')) {
        const targetTabId = overId.slice('sidebar-tab:'.length);
        const oldIndex = sidebarPrefs.tabOrder.indexOf(tabId);
        const newIndex = sidebarPrefs.tabOrder.indexOf(targetTabId);
        if (oldIndex >= 0 && newIndex >= 0) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            tabOrder: arrayMove(sidebarPrefs.tabOrder, oldIndex, newIndex),
          });
        }
      }
      return;
    }

    if (activeId.startsWith('store-widget:')) {
      const widgetId = activeId.slice('store-widget:'.length) as SidebarRecentWidgetId;
      if (overId !== 'sidebar-widgets' && !overId.startsWith('sidebar-widget:')) return;

      const nextOrder: SidebarRecentWidgetId[] = overId.startsWith('sidebar-widget:')
        ? [widgetId, ...sidebarPrefs.recentOrder.filter((w) => w !== widgetId)]
        : sidebarPrefs.recentOrder;

      updateSidebarPrefs({
        ...sidebarPrefs,
        showRecentActivity: true,
        recentOrder: nextOrder,
        showRecentDevices: widgetId === 'devices' ? true : sidebarPrefs.showRecentDevices,
        showRecentChats: widgetId === 'chats' ? true : sidebarPrefs.showRecentChats,
      });
      return;
    }

    if (activeId.startsWith('sidebar-widget:')) {
      const widgetId = activeId.slice('sidebar-widget:'.length) as SidebarRecentWidgetId;
      if (overId === 'widget-store') {
        updateSidebarPrefs({
          ...sidebarPrefs,
          showRecentDevices: widgetId === 'devices' ? false : sidebarPrefs.showRecentDevices,
          showRecentChats: widgetId === 'chats' ? false : sidebarPrefs.showRecentChats,
        });
        return;
      }
      if (overId.startsWith('sidebar-widget:')) {
        const targetWidgetId = overId.slice('sidebar-widget:'.length) as SidebarRecentWidgetId;
        const oldIndex = sidebarPrefs.recentOrder.indexOf(widgetId);
        const newIndex = sidebarPrefs.recentOrder.indexOf(targetWidgetId);
        if (oldIndex >= 0 && newIndex >= 0) {
          updateSidebarPrefs({
            ...sidebarPrefs,
            recentOrder: arrayMove(sidebarPrefs.recentOrder, oldIndex, newIndex),
          });
        }
      }
    }
  };

  const onDragCancel = () => {
    setActiveSidebarDragId(null);
  };

  return {
    activeSidebarDragId,
    sensors,
    emptySensors,
    onDragStart,
    onDragEnd,
    onDragCancel,
  };
}
