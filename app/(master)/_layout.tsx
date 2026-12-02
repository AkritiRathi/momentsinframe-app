import { useEffect, useRef } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { Colors } from '../../constants/colors';
import { onOrganiserPasswordForgotten } from '../../lib/auth';

export default function MasterLayout() {
  const router = useRouter();
  const segments = useSegments();
  const inFront = useRef(false);
  inFront.current = segments[0] === '(master)';

  // ⭐ The saved Organiser password was refused (changed on another phone):
  // ask for it again (2026-12-01, the user's yes). ⛔ Only when an Organiser
  // screen is the one in front: these screens can stay alive under others.
  useEffect(() => onOrganiserPasswordForgotten(() => {
    if (inFront.current) router.replace('/(auth)/organiser-login');
  }), [router]);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: Colors.background } }} />
  );
}
