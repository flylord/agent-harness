import type { RunEvent } from '@harness/shared';

export const KIND_COLOR: Record<RunEvent['kind'], string> = {
  system: 'text-gray-500 dark:text-gray-400',
  assistant: 'text-gray-900 dark:text-gray-100',
  tool_use: 'text-blue-700 dark:text-blue-400',
  tool_result: 'text-teal-700 dark:text-teal-400',
  result: 'font-semibold text-green-700 dark:text-green-400',
  rate_limit: 'text-orange-600 dark:text-orange-400',
  harness: 'text-purple-700 dark:text-purple-400',
  stderr: 'text-red-600 dark:text-red-400',
};
