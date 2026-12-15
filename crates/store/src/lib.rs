//! Adaptador de almacenamiento: SQLite (rusqlite) y migraciones. Implementa puertos de `nido-domain`.

#[cfg(test)]
mod tests {
    use rusqlite::Connection;

    #[test]
    fn sqlcipher_cifra_y_tiene_fts5() {
        let dir = std::env::temp_dir().join(format!("nido-spike-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("db.sqlite");
        let key = "x'2DD29CA851E7B56E4697B0E1F08507293D761A05CE4D1B628663F411A8086D99'";

        let c = Connection::open(&path).unwrap();
        c.pragma_update(None, "key", key).unwrap();
        c.execute_batch("CREATE VIRTUAL TABLE t USING fts5(x); INSERT INTO t VALUES ('hola mundo');")
            .unwrap();
        drop(c);

        // Sin clave no se puede leer.
        let c = Connection::open(&path).unwrap();
        assert!(c.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err());
        // Con clave, sí, y FTS5 responde.
        c.pragma_update(None, "key", key).unwrap();
        let n: i64 = c
            .query_row("SELECT count(*) FROM t WHERE t MATCH 'mundo'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 1);
        drop(c);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
