import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Live list of the home's irregular expenses (sinking funds).
export function useSinking(homeId) {
  const [entries, setEntries] = useState([]);

  useEffect(() => {
    if (!homeId) return undefined;
    return onSnapshot(
      collection(db, "homes", homeId, "sinking"),
      (snapshot) =>
        setEntries(
          snapshot.docs.map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              name: data.name || "",
              amount: Number(data.amount) || 0,
              category: data.category || "Other",
              dueMonth: Number(data.dueMonth) || 1,
              every: Number(data.every) || 12,
              saved: Number(data.saved) || 0,
              savedFor: data.savedFor || null,
            };
          })
        ),
      (error) => console.error("Could not load irregular expenses:", error)
    );
  }, [homeId]);

  return { entries };
}
