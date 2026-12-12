import { redirect } from 'next/navigation'

// The root segment only redirects to /chat; validation of a throwing segment
// reports the NEXT_REDIRECT as a failure, so opt out here.
export const instant = false

export default function Home() {
  redirect('/chat')
}
