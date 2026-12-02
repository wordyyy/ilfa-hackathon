# Авторазвёртывание «Ильфы»

Таймер `ilfa-demo-deploy.timer` проверяет ветку `main` репозитория `wordyyy/ilfa-hackathon` каждые пять минут. Скрипт использует выделенный SSH-ключ на VPS и хранит полученные ревизии в `/srv/ilfa/ops/repository.git`. Релизы собираются из архивов Git в `/srv/ilfa/releases`.

Обновляются сервисы `backend` и `frontend` проекта Compose `ilfa-demo`. Настройки берутся из `/srv/ilfa/demo/compose.env`, а рабочая SQLite остаётся в `/srv/ilfa/data`. Перед переключением скрипт создаёт и проверяет отдельную копию базы. Если запуск или проверка новой версии завершается ошибкой, скрипт восстанавливает предыдущие образы. Копии базы хранятся отдельно в `/srv/ilfa/ops/state/backups`. Восстановление SQLite выполняется вручную.

Перед первым запуском объедините текущую серверную ревизию с `main`. Файлы устанавливаются от root из проверенного checkout на VPS.

```sh
install -m 0700 ops/deploy-main /srv/ilfa/ops/deploy-main
install -m 0600 ops/compose.release.yml /srv/ilfa/ops/compose.release.yml
install -m 0644 ops/ilfa-demo-deploy.service ops/ilfa-demo-deploy.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now ilfa-demo-deploy.timer
```

Состояние таймера, журнал и текущая ревизия доступны на VPS.

```sh
systemctl list-timers ilfa-demo-deploy.timer
journalctl -u ilfa-demo-deploy.service -n 40 --no-pager
cat /srv/ilfa/ops/state/last-good
```

Правки приложения отправляйте в GitHub через обычный Git-процесс. После попадания изменений в `main` таймер заберёт новую версию. Изменения в файлах `ops/` устанавливаются отдельно после проверки.
