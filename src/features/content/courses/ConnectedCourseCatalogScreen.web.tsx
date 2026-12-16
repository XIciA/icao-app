import { useEffect } from 'react';

// Load the original document with its own fonts, styles and interactions.
// Replace the Expo route so Back returns straight to Discover.
export function ConnectedCourseCatalogScreen() {
  useEffect(() => {
    window.location.replace('/discover-courses.html');
  }, []);
  return null;
}
