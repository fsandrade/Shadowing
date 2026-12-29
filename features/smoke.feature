Feature: BDD harness smoke
  Scenario: App home loads
    Given the app is open
    Then I see the practice setup heading "What do you want to practise?"
