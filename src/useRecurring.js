import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Live list of the home's recurring transactions, sorted by day of the month.
export function useRecurring(homeId) {
  const [recurring, setRecurring] = useState([]);

  useEffect(() => {
    if (!homeId) return undefined;

    return onSnapshot(
      collection(db, "homes", homeId, "recurring"),
      (snapshot) => {
        const next = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            description: data.description || "",
            amount: Number(data.amount) || 0,
            category: data.category || "Other",
            type: data.type || "expense",
            day: Number(data.day) || 1,
            startMonth: data.startMonth || "0000-00",
            skippedMonths: Array.isArray(data.skippedMonths) ? data.skippedMonths : [],
            bankNames: Array.isArray(data.bankNames) ? data.bankNames : [],
          };
        });
        next.sort((a, b) => a.day - b.day || a.description.localeCompare(b.description));
        setRecurring(next);
      },
      (error) => console.error("Could not load recurring transactions:", error)
    );
  }, [homeId]);

  return { recurring };
}

// Pure date helpers live in recurringMath.js (no Firebase there, easy to test)
export { dateInMonth, dueInMonth } from "./recurringMath.js";
