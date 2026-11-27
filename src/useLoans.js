import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "./firebase";

// Live list of the home's loans (for the payoff plan).
export function useLoans(homeId) {
  const [loans, setLoans] = useState([]);

  useEffect(() => {
    if (!homeId) return undefined;
    return onSnapshot(
      collection(db, "homes", homeId, "loans"),
      (snapshot) =>
        setLoans(
          snapshot.docs
            .map((docSnap) => {
              const data = docSnap.data();
              return {
                id: docSnap.id,
                name: data.name || "",
                balance: Number(data.balance) || 0,
                rate: Number(data.rate) || 0,
                payment: Number(data.payment) || 0,
              };
            })
            .sort((a, b) => b.balance - a.balance)
        ),
      (error) => console.error("Could not load loans:", error)
    );
  }, [homeId]);

  return { loans };
}
