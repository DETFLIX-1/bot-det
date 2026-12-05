import { ContentType } from '../types';

export const SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbybFjuOxh7yfTVLUjM_1wIGwXjOVCTrHZX-Il_yXmDB_t-Pf9HRXbR8iijE8BXIf5ONOg/exec';

export function mapMovieTypeToSheetCategory(type?: ContentType | string): string {
  switch (type) {
    case 'anime':
      return 'anime';
    case 'series':
      return 'series';
    case 'kdrama':
      return 'kdrama';
    case 'jdrama':
      return 'jdrama';
    case 'cdrama':
      return 'cdrama';
    case 'movie':
    default:
      return 'movies';
  }
}

export async function tickWebsiteInSheet(
  movieTitle: string,
  category: string = 'movies'
): Promise<void> {
  if (!movieTitle || !movieTitle.trim()) return;

  try {
    await fetch(SCRIPT_URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: movieTitle.trim(),
        source: 'bot',
        category
      })
    });
    console.log('Synced to sheet!');
  } catch (error) {
    console.error('Sync failed:', error);
  }
}
