tests/unit/koppy-control-deck.test.js | eski: 56px tile/grid, x başına kaldırma, old empty text, first/last copy wording and old command labels | yeni: 44px frames/5 copy +2, single Temizle, installed version + short copy age, selected palette keyboard + action checks, true empty wording | neden: K42 changed panel contract

tests/unit/koppy-panel-v2.test.js | eski: status says güncel/Şimdi kur and settings command | yeni: actual installed version, Yenile, failure action and Çubuğu taşı command | neden: status strip and palette contract changed

tests/unit/koppy-update.test.js | eski: background releases mutate health row to güncel / kendiliğinden kurulacak / error | yeni: health status stays connected and reports installed version; errors/actions are tested separately in control-deck suite | neden: K42 separates update check from status display

tests/e2e/control-deck.spec.js | eski: surface v3 empty and ctrl label, old command list | yeni: K42 empty prompt/no count/4-command overlay/hint/navigation/move command | neden: new presentation and command palette

tests/e2e/update-check.spec.js | eski: status update popup/install behavior | yeni: click single status-row Yenile and assert real GET/error | neden: checking no longer implies install

tests/e2e/surface-v3.spec.js | eski: 56px tiles, per-item remove, summary row, old update/install commands, settings palette | yeni: 44px 3 frames / +2 overflow / clear / current one-action error and 4 command list | neden: K42 contract

tests/e2e/settings-bridge-onboarding.spec.js | old .kbd selector | .palette-trigger, preserve settings integration path despite palette removal | selector renamed

tests/e2e/settings-continuity.spec.js | old .kbd and .summary | palette trigger and live bundle count assertion | selector/data presentation changed

tests/e2e/settings-ui.spec.js | old .kbd | palette trigger | selector renamed
