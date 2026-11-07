import React, { Component } from 'react'
import { AlertTriangle, Home, RefreshCw } from 'lucide-react'
import Button from './Button.jsx'
import Card from './Card.jsx'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }

  componentDidCatch(error, errorInfo) {
    console.error('Page render error caught by ErrorBoundary:', error, errorInfo)
  }

  resetError = () => {
    this.setState({ hasError: false, error: null })
    if (this.props.onReset) {
      this.props.onReset()
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 md:p-8 flex items-center justify-center min-h-[400px]">
          <Card className="max-w-lg w-full p-6 text-center border-red-200 shadow-lg">
            <div className="w-14 h-14 mx-auto mb-4 bg-red-100 text-red-600 rounded-2xl flex items-center justify-center">
              <AlertTriangle size={28} />
            </div>
            <h3 className="text-xl font-bold text-slate-900 mb-2">
              Something went wrong loading {this.props.pageName || 'this page'}
            </h3>
            <p className="text-sm text-slate-600 mb-6">
              An unexpected error occurred while displaying this section. Your school records remain safely saved.
            </p>
            {(this.state.error || import.meta.env?.DEV) && (
              <div className="mb-6 p-4 bg-red-50 text-red-800 text-xs font-mono rounded-lg text-left overflow-x-auto max-h-56 border border-red-200">
                <div className="font-bold text-red-900 mb-1">
                  {this.state.error?.name || 'Error'}: {this.state.error?.message || String(this.state.error)}
                </div>
                {this.state.error?.stack && (
                  <pre className="text-[11px] text-red-600 mt-2 whitespace-pre-wrap leading-tight">
                    {this.state.error.stack}
                  </pre>
                )}
              </div>
            )}
            <div className="flex items-center justify-center gap-3">
              <Button
                variant="secondary"
                icon={RefreshCw}
                onClick={() => this.setState({ hasError: false, error: null })}
              >
                Try Again
              </Button>
              <Button
                variant="primary"
                icon={Home}
                onClick={this.resetError}
              >
                Back to Dashboard
              </Button>
            </div>
          </Card>
        </div>
      )
    }

    return this.props.children
  }
}
