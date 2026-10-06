import { useState, useEffect } from 'react'
import './App.css'

function App() {
  const [health, setHealth] = useState(null)

  useEffect(() => {
    fetch('http://localhost:5000/api/health')
      .then(res => res.json())
      .then(data => setHealth(data))
      .catch(() => setHealth({ status: 'unreachable' }))
  }, [])

  return (
    <div className="app">
      <h1>🔔 Notification System</h1>
      <p>Frontend &amp; Backend connected successfully.</p>

      <div className="status-card">
        <h2>API Status</h2>
        {health ? (
          <pre>{JSON.stringify(health, null, 2)}</pre>
        ) : (
          <p>Checking backend...</p>
        )}
      </div>
    </div>
  )
}

export default App
