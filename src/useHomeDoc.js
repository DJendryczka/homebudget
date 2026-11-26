import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Live home document (e.g. the saved account balance), updated when it changes.
export function useHomeDoc(homeId) {
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!homeId) return undefined;
    return onSnapshot(
      doc(db, "homes", homeId),
      (snap) => setData(snap.exists() ? snap.data() : {}),
      (error) => console.error("Could not load home:", error)
    );
  }, [homeId]);

  return data;
}
