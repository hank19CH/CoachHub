import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'

import './assets/main.css'
import { reportError } from './utils/errorReporting'
import { watchErrors } from './utils/errorAlerts'
import { supabase } from './lib/supabase'

const app = createApp(App)

// Errors outside rendering (button handlers, watchers, async actions) show a toast instead of failing silently.
app.config.errorHandler = (err, _instance, info) => reportError(err, info)

// In the deployed app, errors are also logged in the database, which alerts the owner (migration 20270106).
if (import.meta.env.PROD) {
  watchErrors(async e => {
    await supabase.rpc('report_app_error', { p_message: e.message, p_place: e.place, p_path: e.path })
  })
}

app.use(createPinia())
app.use(router)

app.mount('#app')
