import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Live list of the home's savings goals.
export function useGoals(homeId) {
  const [goals, setGoals] = useState([]);

  useEffect(() => {
    if (!homeId) return undefined;
    return onSnapshot(
      collection(db, "homes", homeId, "goals"),
      (snapshot) =>
        setGoals(
          snapshot.docs.map((docSnap) => {
            const data = docSnap.data();
            return {
              id: docSnap.id,
              name: data.name || "",
              target: Number(data.target) || 0,
              saved: Number(data.saved) || 0,
              deadline: data.deadline || "2099-12",
            };
          })
        ),
      (error) => console.error("Could not load savings goals:", error)
    );
  }, [homeId]);

  return { goals };
}
