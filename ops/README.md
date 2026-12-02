# Авторазвёртывание «Ильфы»

При каждом push в `main` репозитория `wordyyy/ilfa-hackathon` GitHub Actions передаёт по SSH команду `request-deploy` пользователю `ilfa-deploy-trigger` на VPS. Команда создаёт файл `/var/lib/ilfa-deploy-trigger/events/requested`. За ним следит `ilfa-demo-deploy.path`, который запускает службу развёртывания. Успешный запуск workflow подтверждает приём запроса сервером. Результат выкладки и ревизию проверяют на VPS.

Перед чтением `main` служба удаляет файл запроса. Если во время сборки придёт ещё один push, файл появится снова и systemd запустит следующую проверку сразу после завершения текущей. Несколько ожидающих запросов объединяются в одну проверку актуальной вершины `main`. Резервный таймер `ilfa-demo-deploy.timer` проверяет ветку раз в 30 минут после окончания предыдущей проверки, в том числе если GitHub Actions не смог связаться с VPS.

Для чтения GitHub сервер использует отдельный SSH-ключ. Скрипт хранит полученные ревизии в `/srv/ilfa/ops/repository.git` и собирает релизы из архивов Git в `/srv/ilfa/releases`.

Обновляются сервисы `backend` и `frontend` проекта Compose `ilfa-demo`. Настройки берутся из `/srv/ilfa/demo/compose.env`, а рабочая SQLite остаётся в `/srv/ilfa/data`. Перед переключением скрипт создаёт и проверяет отдельную копию базы. Если запуск или проверка новой версии завершается ошибкой, скрипт восстанавливает предыдущие образы. Копии базы хранятся отдельно в `/srv/ilfa/ops/state/backups`. Восстановление SQLite выполняется вручную.

Для релизов с фоновым разбором комментариев строка `ILFA_DECISION_ENABLED=1` включает профиль `decision`. Выкладка ждёт готовности Kev‑4B перед запуском CRM. Для модели требуются локальный GGUF `/srv/ilfa/models/Kev-4B-Q4_K_M.gguf` и закреплённый в Compose образ llama.cpp в локальном кеше Docker. Модель доступна backend через внутреннюю сеть. При откате на релиз без фоновой обработки флаг выключается и сервис модели останавливается.

Перед первым запуском объедините текущую серверную ревизию с `main`. На VPS создайте системного пользователя `ilfa-deploy-trigger` с домашним каталогом `/var/lib/ilfa-deploy-trigger`, оболочкой для запуска принудительной команды и отключённым входом по паролю. Домашний каталог, `.ssh` и `.ssh/authorized_keys` должны принадлежать root и быть доступны SSH для чтения. Пользователю нужна запись только в подкаталог `events`. Развёртывание выполняет служба systemd, поэтому пользователю достаточно обычных прав без sudo и доступа к Docker.

Создайте отдельную пару ключей для запросов из GitHub Actions. Закрытый ключ сохраните в секрете репозитория `ILFA_DEPLOY_TRIGGER_KEY`. Открытый ключ запишите одной строкой в `/var/lib/ilfa-deploy-trigger/.ssh/authorized_keys` после префикса `restrict,command="/usr/local/libexec/ilfa-request-deploy" `. В workflow закреплён открытый ключ SSH-сервера. При смене ключа сервера сверьте новый ключ через доверенный канал и обновите его в workflow.

Из проверенного checkout на VPS установите файлы от root.

```sh
install -m 0700 ops/deploy-main /srv/ilfa/ops/deploy-main
install -m 0600 ops/compose.release.yml /srv/ilfa/ops/compose.release.yml
install -D -m 0755 ops/request-deploy /usr/local/libexec/ilfa-request-deploy
install -m 0644 ops/ilfa-demo-deploy.service ops/ilfa-demo-deploy.path ops/ilfa-demo-deploy.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now ilfa-demo-deploy.path ilfa-demo-deploy.timer
```

Проверить наблюдение за запросами, резервный таймер, журнал выкладки и SHA последней успешно запущенной версии можно на VPS.

```sh
systemctl is-active ilfa-demo-deploy.path
systemctl list-timers ilfa-demo-deploy.timer
journalctl -u ilfa-demo-deploy.service -n 40 --no-pager
cat /srv/ilfa/ops/state/last-good
```

Правки приложения отправляйте в GitHub через обычный Git-процесс. Изменения в файлах `ops/` устанавливаются на VPS отдельно после проверки.
