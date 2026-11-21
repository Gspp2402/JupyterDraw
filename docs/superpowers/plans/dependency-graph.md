# Dependency Graph — JupyterDraw upgrade

## DAG dei task (mermaid)

```mermaid
graph TD
    T01[Rimuovi pan]:::ui
    T02[Rimuovi undo/redo]:::ui
    T03[Rimuovi zoom]:::ui
    T04[Rimuovi cancella tutto]:::ui
    T05[Ctrl+A seleziona tutto]:::shortcut
    T06[Ctrl+X taglia]:::shortcut
    T07[Specchiamento selezione]:::feature
    T08[Griglia 60%]:::layout
    T09[Risolvi File Changed]:::save
    T10[Import immagini]:::feature
    T11[Clipboard cross-notebook]:::feature
    T12[Selezione precisa zoom]:::feature
    T13[No ensureHeight su drag]:::feature
    T14[Test suite]:::validation
    T15[README]:::validation
    T16[Build]:::validation

    T04 --> T05
    T06 --> T11
    T01 & T02 & T03 & T04 & T05 & T06 & T07 & T08 & T09 & T10 & T11 & T12 & T13 --> T14
    T14 --> T15
    T14 --> T16

    classDef ui fill:#e1f5fe,stroke:#01579b;
    classDef shortcut fill:#fff3e0,stroke:#e65100;
    classDef feature fill:#e8f5e9,stroke:#1b5e20;
    classDef layout fill:#f3e5f5,stroke:#4a148c;
    classDef save fill:#ffebee,stroke:#b71c1c;
    classDef validation fill:#eceff1,stroke:#37474f;
```

## Matrice di dipendenze

| Task | Depende da | Bloccato da | Parallelizzabile con |
|---|---|---|---|
| T-01 | — | — | T-02, T-03, T-04, T-07, T-08, T-09, T-10, T-12 |
| T-02 | — | — | T-01, T-03, T-04, T-07, T-08, T-09, T-10, T-12 |
| T-03 | — | — | T-01, T-02, T-04, T-07, T-08, T-09, T-10, T-12 |
| T-04 | — | — | T-01, T-02, T-03, T-07, T-08, T-09, T-10, T-12 |
| T-05 | T-04 | T-04 | T-06, T-07, T-08, T-09, T-10, T-12 |
| T-06 | — | — | T-01..T-05, T-07..T-13 |
| T-07 | — | — | T-01..T-06, T-08..T-13 |
| T-08 | — | — | T-01..T-07, T-09..T-13 |
| T-09 | — | — | T-01..T-08, T-10..T-13 |
| T-10 | — | — | T-01..T-09, T-11..T-13 |
| T-11 | T-06 | T-06 | T-01..T-05, T-07..T-10, T-12, T-13 |
| T-12 | — | — | T-01..T-11, T-13 |
| T-13 | — | — | T-01..T-12 |
| T-14 | T-01..T-13 | tutti i precedenti | — |
| T-15 | T-14 | T-14 | — |
| T-16 | T-14 | T-14 | — |

## Critical path

T-04 → T-05 → T-14 → T-15/T-16 (lunghezza: 4 task sequenziali, ma T-05 è breve)

Il vero collo di bottone è T-10 (import immagini, ~4h) che può girare in parallelo con quasi tutto.

## Workstream paralleli (esecuzione consigliata)

| Workstream | Task | Eseguibili in parallelo |
|---|---|---|
| WS1 UI cleanup | T-01, T-02, T-03, T-04 | Sì, tutti insieme |
| WS2 Scorciatoie | T-05, T-06 | T-05 dopo T-04; T-06 indipendente |
| WS3 Selezione | T-07, T-12, T-13 | Sì, tutti insieme |
| WS4 Layout | T-08 | Indipendente |
| WS5 Salvataggio | T-09 | Indipendente |
| WS6 Feature nuove | T-10, T-11 | T-11 dopo T-06; T-10 indipendente |
| WS7 Validazione | T-14, T-15, T-16 | Sequenziali dopo tutti i precedenti |

## Stima totale per workstream (ore)

| Workstream | Ore | Parallelizzabile |
|---|---|---|
| WS1 | 2.0 | Sì (4 task × 0.5h) |
| WS2 | 2.0 | Parzialmente (T-05 dopo T-04) |
| WS3 | 4.5 | Sì |
| WS4 | 0.5 | Sì |
| WS5 | 2.0 | Sì |
| WS6 | 6.0 | Parzialmente (T-11 dopo T-06) |
| WS7 | 2.0 | No (sequenziale) |
| **Totale critico** | **~12-14 ore** | con parallelismo |
