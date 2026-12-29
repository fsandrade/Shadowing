Feature: BDD support helpers smoke
  Scenario: Fake browser hooks are installed
    Given the app is open
    Then fake speech hooks are installed
    And fake audio hooks are installed
