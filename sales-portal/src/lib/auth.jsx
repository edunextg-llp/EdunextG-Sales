import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { getToken, getUser, logout, portalApi, setApiDistributor, SIGN_IN_URL, startIdleWatch } from "@/lib/api";

// Session from the main site's sign-in page. `profile` is the sales person, `distributors` the
// ones assigned to them and `current` the one being worked for (chosen at the top of the page).
// Not signed in → the main sign-in page; signed in as someone else (admin, staff…) → `notSalesPerson`.
const AuthContext = createContext(null);
const CHOSEN_KEY = "sales_portal_distributor";

export function AuthProvider({ children }) {
  const signedIn = Boolean(getToken());
  const isSalesPerson = getUser()?.role === "sales_person";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [chosenId, setChosenId] = useState(() => Number(localStorage.getItem(CHOSEN_KEY)) || null);

  // Again after a change, so the balances and the assigned distributors are up to date.
  const reload = useCallback(() => portalApi("/me").then(setData), []);

  useEffect(() => {
    if (!signedIn) {
      window.location.replace(SIGN_IN_URL);
      return undefined;
    }
    if (!isSalesPerson) return undefined;
    reload().catch((err) => setError(err.message));
    return startIdleWatch();
  }, [signedIn, isSalesPerson, reload]);

  const distributors = useMemo(() => data?.distributors || [], [data]);
  const current = distributors.find((d) => d.id === chosenId) || distributors[0] || null;
  setApiDistributor(current?.id ?? null); // before the pages below load their data

  const select = useCallback((id) => {
    localStorage.setItem(CHOSEN_KEY, String(id));
    setChosenId(id);
  }, []);

  const value = useMemo(
    () => ({
      profile: data?.salesPerson || null,
      distributors,
      current,
      select,
      reload,
      error,
      logout,
      notSalesPerson: signedIn && !isSalesPerson,
      ready: Boolean(data),
    }),
    [data, distributors, current, select, reload, error, signedIn, isSalesPerson]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
