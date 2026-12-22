/**
 * The daily sync in the background. The OS decides when it runs (iOS usually overnight, and
 * not at all if the app was swiped away), so the app also syncs when opened (see useAutoSync).
 */
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { BACKGROUND_INTERVAL_MINUTES } from '../config';
import { listWorkbooks } from '../db/db';
import { sync } from './engine';

export const SYNC_TASK = 'spendscope-daily-sync';

// Must run at import time, before the app registers or the OS wakes it for the task.
TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    if (!(await listWorkbooks()).length) return BackgroundTask.BackgroundTaskResult.Success;
    await sync('background');
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function registerBackgroundSync(): Promise<boolean> {
  const status = await BackgroundTask.getStatusAsync();
  if (status !== BackgroundTask.BackgroundTaskStatus.Available) return false;
  if (!(await TaskManager.isTaskRegisteredAsync(SYNC_TASK))) {
    await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: BACKGROUND_INTERVAL_MINUTES });
  }
  return true;
}

export async function unregisterBackgroundSync(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(SYNC_TASK)) await BackgroundTask.unregisterTaskAsync(SYNC_TASK);
}
