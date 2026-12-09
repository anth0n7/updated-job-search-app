import { useState } from "react";
import { RouterProvider, type createBrowserRouter } from "react-router";
import { SignInRefusalProvider, takeSignInRefusal } from "@/lib/sign-in";

// The app inside its router. A refused Google sign-in is read from the address before the
// router's first redirect can drop it.
export function App({ router }: { router: ReturnType<typeof createBrowserRouter> }) {
  const [signInRefusal] = useState(takeSignInRefusal);
  return (
    <SignInRefusalProvider value={signInRefusal}>
      <RouterProvider router={router} />
    </SignInRefusalProvider>
  );
}
