import { useCallback, useEffect, useRef, useState } from "react";
import { errText } from "./shared";

export function useAdminList<T>(read: () => Promise<T[]>) {
  const [list, setList] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    setError("");
    try {
      const items = await read();
      if (sequence.current === id) setList(items);
    } catch (err) {
      if (sequence.current !== id) return;
      setError(errText(err));
      setList(null);
    } finally {
      if (sequence.current === id) setLoading(false);
    }
  }, [read]);
  useEffect(() => {
    void load();
    return () => { sequence.current++; };
  }, [load]);
  return { list, setList, error, loading, setLoading, load };
}
