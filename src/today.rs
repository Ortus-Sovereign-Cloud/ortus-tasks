//! Tasks on the start page (core's Today): the person's open tasks due
//! within a day or overdue, with their project.

use ortus_core::instance::Instance;
use ortus_core::today::{Item, Today};

use crate::store;

/// How far ahead a due task counts as needing the person today.
const AHEAD_MS: i64 = 86_400_000;

pub async fn today(instance: &Instance, user: &str, now: i64) -> Result<Today, String> {
    let s = instance.store.as_ref();
    let e = |e: ortus_core::storage::StoreError| e.to_string();
    let projects = store::projects_of(s, user).await.map_err(e)?;
    let needs = store::assigned_to(s, user)
        .await
        .map_err(e)?
        .into_iter()
        .filter(|t| t.state != "done" && t.due_at.is_some_and(|d| d <= now + AHEAD_MS))
        .take(4)
        .map(|t| Item {
            kind: "task".into(),
            detail: projects
                .iter()
                .find(|p| p.id == t.project)
                .map(|p| p.name.clone())
                .unwrap_or_default(),
            path: format!("/tasks?project={}&task={}", t.project, t.id),
            title: t.title,
            at: t.updated_at,
            due: t.due_at,
            count: None,
        })
        .collect();
    Ok(Today {
        needs,
        ..Today::default()
    })
}
