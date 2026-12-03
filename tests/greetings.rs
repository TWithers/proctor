use laravel::testing::prelude::*;

#[laravel::test]
async fn it_greets_a_visitor_by_name(app: Application) {
    app.get("/greetings/Taylor")
        .await
        .assert_ok()
        .assert_see("Hello, Taylor!");
}
