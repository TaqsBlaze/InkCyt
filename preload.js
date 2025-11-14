const { contextBridge, ipcRenderer } = require('electron');

/**
 * Preload Script - Context Bridge
 * 
 * This script runs before the renderer process loads.
 * It safely exposes specific IPC methods to the frontend
 * while maintaining security through context isolation.
 */

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('api', {
  
  // ============ PRINT JOBS API ============
  jobs: {
    /**
     * Get all print jobs
     * @returns {Promise<Array>} Array of job objects
     */
    getAll: () => ipcRenderer.invoke('jobs:getAll'),
    
    /**
     * Add a new print job
     * @param {Object} jobData - Job details (clientName, jobType, quantity, cost, date, status)
     * @returns {Promise<Object>} Created job object with id
     */
    add: (jobData) => ipcRenderer.invoke('jobs:add', jobData),
    
    /**
     * Update an existing print job
     * @param {string} id - Job ID
     * @param {Object} updates - Fields to update
     * @returns {Promise<Object>} Updated job object
     */
    update: (id, updates) => ipcRenderer.invoke('jobs:update', { id, updates }),
    
    /**
     * Delete a print job
     * @param {string} id - Job ID
     * @returns {Promise<boolean>} Success status
     */
    delete: (id) => ipcRenderer.invoke('jobs:delete', id)
  },
  
  // ============ SALES API ============
  sales: {
    /**
     * Get all sales records
     * @returns {Promise<Array>} Array of sale objects
     */
    getAll: () => ipcRenderer.invoke('sales:getAll'),
    
    /**
     * Add a new sale record
     * @param {Object} saleData - Sale details (date, amount, notes)
     * @returns {Promise<Object>} Created sale object with id
     */
    add: (saleData) => ipcRenderer.invoke('sales:add', saleData),
    
    /**
     * Delete a sale record
     * @param {string} id - Sale ID
     * @returns {Promise<boolean>} Success status
     */
    delete: (id) => ipcRenderer.invoke('sales:delete', id)
  },
  
  // ============ EXPENSES API ============
  expenses: {
    /**
     * Get all expense records
     * @returns {Promise<Array>} Array of expense objects
     */
    getAll: () => ipcRenderer.invoke('expenses:getAll'),
    
    /**
     * Add a new expense record
     * @param {Object} expenseData - Expense details (date, category, amount, notes)
     * @returns {Promise<Object>} Created expense object with id
     */
    add: (expenseData) => ipcRenderer.invoke('expenses:add', expenseData),
    
    /**
     * Delete an expense record
     * @param {string} id - Expense ID
     * @returns {Promise<boolean>} Success status
     */
    delete: (id) => ipcRenderer.invoke('expenses:delete', id)
  },
  
  // ============ REPORTS API ============
  reports: {
    /**
     * Get dashboard statistics for today
     * @returns {Promise<Object>} Object with jobsToday, totalSales, totalExpenses, netProfit
     */
    getDashboard: () => ipcRenderer.invoke('reports:getDashboard'),
    
    /**
     * Get report for a specific date range
     * @param {string} startDate - Start date (YYYY-MM-DD)
     * @param {string} endDate - End date (YYYY-MM-DD)
     * @returns {Promise<Object>} Report object with jobs, sales, expenses arrays and totals
     */
    getByPeriod: (startDate, endDate) => ipcRenderer.invoke('reports:getByPeriod', { startDate, endDate })
  },
  // ============ NEW: MONITORING API ============
  monitoring: {
    /**
     * Listen for print job status updates.
     * @param {Function} callback - Function to run with job data. (job) => { ... }
     * @returns {Function} - A function to remove the listener.
     */
    onPrintJobUpdate: (callback) => {
      const listener = (event, job) => callback(job);
      ipcRenderer.on('print-job-updated', listener);
      
      // Return a function to remove this specific listener
      return () => {
        ipcRenderer.removeListener('print-job-updated', listener);
      };
    }
  },

  // ============ NEW: MONITORED JOBS LOG API ============
  monitoredJobs: {
    /**
     * Get all historical monitored print jobs from the log file.
     * @returns {Promise<Array>} Array of monitored job objects
     */
    getAll: () => ipcRenderer.invoke('monitoredJobs:getAll'),

    /**
     * Listen for new print jobs detected by the system (real-time).
     * @param {Function} callback - Function to run with job data. (job) => { ... }
     */
    onJobDetected: (callback) => 
      ipcRenderer.on('print-job-detected', (event, job) => callback(job))
  },

  settings: {
    /**
     * Get the current cost settings
     * @returns {Promise<Object>} Cost settings object
     */
    get: () => ipcRenderer.invoke('settings:get'),

    /**
     * Save the cost settings
     * @param {Object} settingsData - The complete cost settings object
     * @returns {Promise<boolean>} Success status
     */
    save: (settingsData) => ipcRenderer.invoke('settings:save', settingsData)
  },
});

/**
 * Security Notes:
 * - contextIsolation is enabled in main.js
 * - Only specific, whitelisted IPC channels are exposed
 * - No direct access to Node.js APIs from renderer
 * - All communication goes through controlled invoke() calls
 */