import type { SpecCheckpointId } from '@fuse/shared';
import { demoKind } from './demoKind.ts';

export const labels = {
  problem: 'Who it’s for', pitch: 'First action', scope: 'Extra feature', journey: 'When you come back',
  brand: 'How it looks', stack: 'Where it runs', integrations: 'Other services', security: 'Privacy',
  constraints: 'Without internet', milestones: 'First test', review: 'Review your plan',
};

type Topic = Exclude<SpecCheckpointId, 'review'>;
const topics: Record<Topic, [string, string, string, string]> = {
  problem: ['Who are you making this app for?', 'Just me', 'My team', 'Anyone'],
  pitch: ['What should you be able to do first?', 'Create a new item', 'Try an example', 'Open a saved item'],
  scope: ['Which extra feature would help most?', 'Edit saved items', 'Search', 'Share a link'],
  journey: ['What should you see when you reopen the app?', 'Their last open item', 'A list of recent items', 'A blank page'],
  brand: ['How should the app look?', 'Simple and clean', 'Bright and playful', 'Dark and bold'],
  stack: ['Where do you want to open the app?', 'In a web browser', 'On a computer', 'On a phone'],
  integrations: ['What should the app connect to?', 'No other services', 'Calendar', 'Cloud storage'],
  security: ['Who can see what you save?', 'Only the person who saved it', 'Invited teammates', 'Everyone'],
  constraints: ['What should the app do if you lose internet?', 'Save a draft', 'Show saved items', 'Ask me to reconnect'],
  milestones: ['What should we test first?', 'Creating an item', 'Saving changes', 'Using the app offline'],
};

export const why: Record<Topic, string> = {
  problem: 'A personal app can be simple. A team may need to share work.',
  pitch: 'This decides what people see first.',
  scope: 'One extra feature keeps the first version manageable.',
  journey: 'You can pick up where you left off or start fresh.',
  brand: 'This guides the layout and how easy it is to read.',
  stack: 'Screen size changes how we arrange the controls.',
  integrations: 'Connecting another service may mean signing in or going online.',
  security: 'This decides whether other people can see what you save.',
  constraints: 'You can keep working with saved data or wait for a connection.',
  milestones: 'This gives us a clear first test before building more.',
};

const weatherTopics: Partial<typeof topics> = {
  pitch: ['Which forecast do you want to see first?', 'Check current weather', 'See hourly forecast', 'View weekly outlook'],
  scope: ['What else should the forecast show?', 'Feels-like temperature', 'Wind and humidity', 'Rain alerts'],
  journey: ['Which city should the app show when you come back?', 'My last city', 'My current location', 'A city I choose'],
  brand: ['How should the forecast look?', 'Large numbers', 'Weather icons', 'A simple chart'],
  integrations: ['Where should the app get its weather data?', 'A weather service', 'Sample data for now', 'My own weather station'],
  security: ['Where should the app save your favorite cities?', 'On this device only', 'In a private account', 'Don’t save them'],
  constraints: ['What should you see when the internet goes out?', 'Last forecast with its time', 'An offline message', 'A retry button'],
  milestones: ['What should we test first?', 'Opening the forecast', 'Changing cities', 'Checking offline weather'],
};

export function settings(topic: Topic, idea: string): [string, string, string, string] {
  if (demoKind(idea) === 'weather') {
    if (topic === 'journey' && /dubai/i.test(idea)) {
      return ['Which city should the app show when you come back?', 'Always Dubai', 'My last city', 'My current location'];
    }
    return weatherTopics[topic] ?? topics[topic];
  }
  if (demoKind(idea) === 'tasks') {
    if (topic === 'journey') return ['Which tasks should you see when you come back?', 'Open tasks', 'All tasks', 'Tasks due today'];
    if (topic === 'constraints') return ['What should work without internet?', 'Show saved tasks', 'Add new tasks', 'Mark tasks done'];
    if (topic === 'milestones') return ['What should we test first?', 'Adding a task', 'Finishing a task', 'Deleting a task'];
    if (topic === 'pitch') return ['How do you want to start your list?', 'Add a task', 'Import a checklist', 'Try a sample list'];
    if (topic === 'scope') return ['What would help you manage a task?', 'Set a due date', 'Assign it to someone', 'Add a reminder'];
  }
  return topics[topic];
}
